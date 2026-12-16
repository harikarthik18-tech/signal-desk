from typing import List

from fastapi import APIRouter, Depends, HTTPException, Response, status
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_current_user_from_header_or_query
from app.api.routes.competitors import _get_user_page
from app.db.session import get_db
from app.models.snapshot import Snapshot
from app.models.user import User
from app.schemas.collection import (
    CollectPageResponse,
    SnapshotDetail,
    SnapshotSummary,
)
from app.services.cache import invalidate_user_cache
from app.services.collector import collect_tracked_page

router = APIRouter(tags=["collection"])


@router.post("/api/pages/{page_id}/collect", response_model=CollectPageResponse)
async def collect_page_now(
    page_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CollectPageResponse:
    """Fetch a tracked page owned by the user and store a clean text snapshot."""
    page = _get_user_page(db, current_user.id, page_id)
    outcome = await collect_tracked_page(db, page)

    if outcome.success and outcome.snapshot is not None:
        try:
            from app.services.price_extractor import store_prices

            store_prices(db, outcome.snapshot, current_user.id, page.competitor_id)
        except Exception:
            pass

    invalidate_user_cache(current_user.id)
    return CollectPageResponse(
        page_id=page.id,
        url=page.url,
        success=outcome.success,
        status=outcome.status,
        warning=outcome.warning,
        kept_previous_snapshot=outcome.kept_previous_snapshot,
        snapshot=(
            SnapshotDetail.model_validate(outcome.snapshot)
            if outcome.snapshot is not None
            else None
        ),
    )


@router.get("/api/snapshots/{snapshot_id}/screenshot")
def get_snapshot_screenshot(
    snapshot_id: int,
    current_user: User = Depends(get_current_user_from_header_or_query),
    db: Session = Depends(get_db),
):
    """Return a snapshot's screenshot PNG (Bearer header or ?token= JWT)."""
    from app.services.screenshot import resolve_screenshot_path

    snapshot = db.scalar(
        select(Snapshot).where(
            Snapshot.id == snapshot_id,
            Snapshot.user_id == current_user.id,
        )
    )
    if snapshot is None or not getattr(snapshot, "screenshot_path", None):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Screenshot not found.",
        )
    if snapshot.screenshot_path.startswith(("http://", "https://")):
        from app.services.object_storage import ObjectStorageService

        img_bytes = ObjectStorageService().get_bytes(snapshot.screenshot_path)
        if img_bytes is not None:
            return Response(content=img_bytes, media_type="image/png")
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Screenshot not found.",
        )
    path = resolve_screenshot_path(snapshot.screenshot_path)
    if not path.exists() or not path.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Screenshot not found.",
        )
    return FileResponse(str(path), media_type="image/png")


@router.get("/api/pages/{page_id}/snapshots", response_model=List[SnapshotSummary])
def list_page_snapshots(
    page_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> List[SnapshotSummary]:
    """List snapshots for a tracked page owned by the authenticated user."""
    _get_user_page(db, current_user.id, page_id)
    snapshots = db.scalars(
        select(Snapshot)
        .where(
            Snapshot.tracked_page_id == page_id,
            Snapshot.user_id == current_user.id,
        )
        .order_by(Snapshot.fetched_at.desc(), Snapshot.id.desc())
    ).all()
    return [SnapshotSummary.model_validate(item) for item in snapshots]


@router.get("/api/snapshots/{snapshot_id}", response_model=SnapshotDetail)
def get_snapshot(
    snapshot_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SnapshotDetail:
    """Retrieve a snapshot owned by the authenticated user."""
    snapshot = db.scalar(
        select(Snapshot).where(
            Snapshot.id == snapshot_id,
            Snapshot.user_id == current_user.id,
        )
    )
    if snapshot is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Snapshot not found.",
        )
    return SnapshotDetail.model_validate(snapshot)
