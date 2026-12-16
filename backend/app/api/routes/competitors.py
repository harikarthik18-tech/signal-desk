from typing import List

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.api.deps import get_current_user
from app.core.logging import get_logger
from app.db.session import get_db, get_read_db
from app.models.competitor import Competitor
from app.models.tracked_page import TrackedPage
from app.models.user import User
from app.schemas.competitor import (
    CompetitorCreate,
    CompetitorResponse,
    CompetitorUpdate,
)
from app.models.price_observation import PriceObservation
from app.schemas.prices import PriceHistoryResponse, PricePointResponse, PriceSeriesResponse
from app.schemas.tracked_page import (
    TrackedPageCreate,
    TrackedPageResponse,
    TrackedPageUpdate,
)
from app.services.cache import cache_client, invalidate_user_cache
from app.services.url_guard import UnsafeURLError, validate_public_url_sync

router = APIRouter(tags=["competitors"])
logger = get_logger(__name__)


def _validate_url_for_creation(url: str) -> None:
    """SSRF guard at creation time: reject private/metadata/etc. URLs.

    Deterministically unsafe URLs (bad scheme, embedded credentials,
    blocked hostnames such as localhost/metadata, and hostnames/IPs
    resolving to non-public addresses) are rejected with 422 before
    anything is persisted. A hostname that simply does not resolve yet
    is *not* rejected here: it cannot be proven unsafe, and the
    collector re-validates with ``validate_public_url`` at fetch time,
    so an unresolvable-at-creation host is still blocked before any
    request is made if it later resolves privately.
    """
    try:
        validate_public_url_sync(url)
    except UnsafeURLError as exc:
        message = str(exc)
        if message.startswith("Could not resolve hostname") or message.startswith(
            "No IP addresses resolved"
        ):
            logger.warning(
                "Tracked page URL hostname not resolvable at creation; "
                "deferring SSRF resolution check to collection time",
                extra={"url": url, "error": message},
            )
            return
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=message,
        ) from exc


def _get_user_competitor(
    db: Session,
    user_id: int,
    competitor_id: int,
    *,
    with_pages: bool = False,
) -> Competitor:
    """Load a competitor belonging to the given user or raise 404."""
    stmt = select(Competitor).where(
        Competitor.id == competitor_id,
        Competitor.user_id == user_id,
    )
    if with_pages:
        stmt = stmt.options(selectinload(Competitor.tracked_pages))
    competitor = db.scalar(stmt)
    if competitor is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Competitor not found.",
        )
    return competitor


def _get_user_page(db: Session, user_id: int, page_id: int) -> TrackedPage:
    """Load a tracked page belonging to the given user or raise 404."""
    page = db.scalar(
        select(TrackedPage).where(
            TrackedPage.id == page_id,
            TrackedPage.user_id == user_id,
        )
    )
    if page is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Tracked page not found.",
        )
    return page


@router.post(
    "/api/competitors",
    response_model=CompetitorResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_competitor(
    payload: CompetitorCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CompetitorResponse:
    """Create a competitor owned by the authenticated user."""
    competitor = Competitor(
        user_id=current_user.id,
        name=payload.name.strip(),
        domain=payload.domain.strip() if payload.domain else None,
        description=payload.description.strip() if payload.description else None,
    )
    db.add(competitor)
    db.commit()
    db.refresh(competitor)
    invalidate_user_cache(current_user.id)
    logger.info(
        "Competitor created",
        extra={"user_id": current_user.id, "competitor_id": competitor.id},
    )
    return CompetitorResponse.model_validate(competitor)


@router.get("/api/competitors", response_model=List[CompetitorResponse])
def list_competitors(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_read_db),
) -> List[CompetitorResponse]:
    """List only the authenticated user's competitors and their tracked pages."""
    cache_key = f"signaldesk:cache:competitors:{current_user.id}"
    cached = cache_client.get_json(cache_key)
    if cached is not None:
        return [CompetitorResponse.model_validate(item) for item in cached]

    competitors = db.scalars(
        select(Competitor)
        .where(Competitor.user_id == current_user.id)
        .options(selectinload(Competitor.tracked_pages))
        .order_by(Competitor.created_at.desc(), Competitor.id.desc())
    ).all()
    result = [CompetitorResponse.model_validate(item) for item in competitors]
    cache_client.set_json(cache_key, [item.model_dump(mode="json") for item in result])
    return result


@router.get("/api/competitors/{competitor_id}", response_model=CompetitorResponse)
def get_competitor(
    competitor_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_read_db),
) -> CompetitorResponse:
    """Get a single competitor owned by the authenticated user."""
    competitor = _get_user_competitor(db, current_user.id, competitor_id, with_pages=True)
    return CompetitorResponse.model_validate(competitor)


@router.patch("/api/competitors/{competitor_id}", response_model=CompetitorResponse)
def update_competitor(
    competitor_id: int,
    payload: CompetitorUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CompetitorResponse:
    """Update a competitor owned by the authenticated user."""
    competitor = _get_user_competitor(db, current_user.id, competitor_id, with_pages=True)
    updates = payload.model_dump(exclude_unset=True)

    if "name" in updates and updates["name"] is not None:
        competitor.name = updates["name"].strip()
    if "domain" in updates:
        competitor.domain = updates["domain"].strip() if updates["domain"] else None
    if "description" in updates:
        competitor.description = (
            updates["description"].strip() if updates["description"] else None
        )

    db.commit()
    db.refresh(competitor)
    invalidate_user_cache(current_user.id)
    logger.info(
        "Competitor updated",
        extra={"user_id": current_user.id, "competitor_id": competitor.id},
    )
    return CompetitorResponse.model_validate(competitor)


@router.delete("/api/competitors/{competitor_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_competitor(
    competitor_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    """Delete a competitor and its tracked pages for the authenticated user."""
    competitor = _get_user_competitor(db, current_user.id, competitor_id)
    db.delete(competitor)
    db.commit()
    invalidate_user_cache(current_user.id)
    logger.info(
        "Competitor deleted",
        extra={"user_id": current_user.id, "competitor_id": competitor_id},
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/api/competitors/{competitor_id}/pages",
    response_model=TrackedPageResponse,
    status_code=status.HTTP_201_CREATED,
)
def add_tracked_page(
    competitor_id: int,
    payload: TrackedPageCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TrackedPageResponse:
    """Add a tracked URL to a competitor owned by the authenticated user."""
    _get_user_competitor(db, current_user.id, competitor_id)
    _validate_url_for_creation(str(payload.url))
    page = TrackedPage(
        user_id=current_user.id,
        competitor_id=competitor_id,
        url=str(payload.url),
        page_type=payload.page_type,
        is_active=payload.is_active,
    )
    db.add(page)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This URL is already tracked for the competitor.",
        )
    db.refresh(page)
    invalidate_user_cache(current_user.id)
    logger.info(
        "Tracked page created",
        extra={
            "user_id": current_user.id,
            "competitor_id": competitor_id,
            "page_id": page.id,
        },
    )
    return TrackedPageResponse.model_validate(page)


@router.get(
    "/api/competitors/{competitor_id}/price-history",
    response_model=PriceHistoryResponse,
)
def get_price_history(
    competitor_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> PriceHistoryResponse:
    """Price observations for a competitor, grouped by (label, currency)."""
    _get_user_competitor(db, current_user.id, competitor_id)
    observations = db.scalars(
        select(PriceObservation)
        .where(
            PriceObservation.competitor_id == competitor_id,
            PriceObservation.user_id == current_user.id,
        )
        .order_by(PriceObservation.captured_at.asc(), PriceObservation.id.asc())
    ).all()
    grouped: dict = {}
    for obs in observations:
        key = (obs.label, obs.currency)
        grouped.setdefault(key, []).append(
            PricePointResponse(captured_at=obs.captured_at, amount=obs.amount, context=obs.context)
        )
    series = [
        PriceSeriesResponse(label=label, currency=currency, points=points)
        for (label, currency), points in sorted(grouped.items(), key=lambda kv: (kv[0][0], kv[0][1]))
    ]
    return PriceHistoryResponse(competitor_id=competitor_id, series=series)


@router.get("/api/competitors/{competitor_id}/pages", response_model=List[TrackedPageResponse])
def list_tracked_pages(
    competitor_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_read_db),
) -> List[TrackedPageResponse]:
    """List tracked URLs for a competitor owned by the authenticated user."""
    _get_user_competitor(db, current_user.id, competitor_id)
    pages = db.scalars(
        select(TrackedPage)
        .where(
            TrackedPage.competitor_id == competitor_id,
            TrackedPage.user_id == current_user.id,
        )
        .order_by(TrackedPage.created_at.desc(), TrackedPage.id.desc())
    ).all()
    return [TrackedPageResponse.model_validate(page) for page in pages]


@router.get("/api/pages/{page_id}", response_model=TrackedPageResponse)
def get_tracked_page(
    page_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_read_db),
) -> TrackedPageResponse:
    """Retrieve a tracked page owned by the authenticated user."""
    page = _get_user_page(db, current_user.id, page_id)
    return TrackedPageResponse.model_validate(page)


@router.patch("/api/pages/{page_id}", response_model=TrackedPageResponse)
def update_tracked_page(
    page_id: int,
    payload: TrackedPageUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TrackedPageResponse:
    """Update a tracked page owned by the authenticated user."""
    page = _get_user_page(db, current_user.id, page_id)
    updates = payload.model_dump(exclude_unset=True)

    if "url" in updates and updates["url"] is not None:
        _validate_url_for_creation(str(updates["url"]))
        page.url = str(updates["url"])
    if "page_type" in updates and updates["page_type"] is not None:
        page.page_type = updates["page_type"]
    if "is_active" in updates and updates["is_active"] is not None:
        page.is_active = updates["is_active"]

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This URL is already tracked for the competitor.",
        )
    db.refresh(page)
    invalidate_user_cache(current_user.id)
    logger.info(
        "Tracked page updated",
        extra={"user_id": current_user.id, "page_id": page.id},
    )
    return TrackedPageResponse.model_validate(page)


@router.delete("/api/pages/{page_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_tracked_page(
    page_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    """Delete a tracked page owned by the authenticated user."""
    page = _get_user_page(db, current_user.id, page_id)
    db.delete(page)
    db.commit()
    invalidate_user_cache(current_user.id)
    logger.info(
        "Tracked page deleted",
        extra={"user_id": current_user.id, "page_id": page_id},
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)
