from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.db.session import get_db, get_read_db
from app.models.change import Change
from app.models.competitor import Competitor
from app.models.insight import Insight
from app.models.tracked_page import TrackedPage
from app.models.user import User
from app.schemas.insights import InsightResponse
from app.services.ai_analyzer import analyze_change
from app.services.cache import invalidate_user_cache

router = APIRouter(tags=["insights"])


def _build_insight_response(
    insight: Insight,
    change: Optional[Change],
    page: Optional[TrackedPage],
    competitor: Optional[Competitor],
    db=None,
) -> InsightResponse:
    screenshot_url = None
    if db is not None and change is not None:
        try:
            from app.models.snapshot import Snapshot
            from app.services.screenshot import screenshot_url_for_snapshot

            snap = db.scalar(select(Snapshot).where(Snapshot.id == change.current_snapshot_id))
            screenshot_url = screenshot_url_for_snapshot(snap)
        except Exception:
            screenshot_url = None
    return InsightResponse(
        id=insight.id,
        change_id=insight.change_id,
        tracked_page_id=page.id if page else None,
        page_url=page.url if page else None,
        competitor_name=competitor.name if competitor else None,
        summary=insight.summary,
        category=insight.category,
        importance=insight.importance,
        evidence_quote=insight.evidence_quote,
        is_verified=insight.is_verified,
        analysis_status=insight.analysis_status,
        model_used=insight.model_used,
        diff_text=change.diff_text if change else None,
        added_text=change.added_text if change else None,
        removed_text=change.removed_text if change else None,
        screenshot_url=screenshot_url,
        created_at=insight.created_at,
    )


@router.get("/api/insights", response_model=List[InsightResponse])
def list_insights(
    analysis_status: Optional[str] = Query(default=None),
    verified_only: bool = Query(default=False),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_read_db),
) -> List[InsightResponse]:
    """List AI insights (and raw diffs for no_ai/unanalyzed items) for the current user."""
    stmt = (
        select(Insight, Change, TrackedPage, Competitor)
        .join(Change, Insight.change_id == Change.id)
        .join(TrackedPage, Change.tracked_page_id == TrackedPage.id)
        .join(Competitor, TrackedPage.competitor_id == Competitor.id)
        .where(Insight.user_id == current_user.id)
    )
    if analysis_status is not None:
        stmt = stmt.where(Insight.analysis_status == analysis_status)
    if verified_only:
        stmt = stmt.where(Insight.is_verified.is_(True))

    rows = db.execute(
        stmt.order_by(Insight.created_at.desc(), Insight.id.desc())
    ).all()
    return [_build_insight_response(ins, chg, pg, comp, db=db) for ins, chg, pg, comp in rows]


@router.get("/api/insights/{insight_id}", response_model=InsightResponse)
def get_insight(
    insight_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_read_db),
) -> InsightResponse:
    """Retrieve a single insight owned by the authenticated user."""
    row = db.execute(
        select(Insight, Change, TrackedPage, Competitor)
        .join(Change, Insight.change_id == Change.id)
        .join(TrackedPage, Change.tracked_page_id == TrackedPage.id)
        .join(Competitor, TrackedPage.competitor_id == Competitor.id)
        .where(
            Insight.id == insight_id,
            Insight.user_id == current_user.id,
        )
    ).first()
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Insight not found.",
        )
    ins, chg, pg, comp = row
    return _build_insight_response(ins, chg, pg, comp, db=db)


@router.post("/api/changes/{change_id}/analyze", response_model=InsightResponse)
async def analyze_change_now(
    change_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> InsightResponse:
    """Run or retry AI analysis for a detected change owned by the user."""
    row = db.execute(
        select(Change, TrackedPage, Competitor)
        .join(TrackedPage, Change.tracked_page_id == TrackedPage.id)
        .join(Competitor, TrackedPage.competitor_id == Competitor.id)
        .where(
            Change.id == change_id,
            Change.user_id == current_user.id,
        )
    ).first()
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Change not found.",
        )
    change, page, competitor = row
    insight = await analyze_change(db, change)
    invalidate_user_cache(current_user.id)
    return _build_insight_response(insight, change, page, competitor, db=db)
