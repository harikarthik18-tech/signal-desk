from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.logging import get_logger
from app.db.session import get_db, get_read_db
from app.models.change import Change
from app.models.competitor import Competitor
from app.models.insight import Insight
from app.models.review import Review
from app.models.tracked_page import TrackedPage
from app.models.user import User
from app.schemas.reviews import ReviewDecisionRequest, ReviewQueueItemResponse
from app.services.cache import invalidate_user_cache

router = APIRouter(tags=["reviews"])
logger = get_logger(__name__)


def _to_review_item(
    review: Review,
    insight: Insight,
    change: Change,
    page: TrackedPage,
    competitor: Competitor,
) -> ReviewQueueItemResponse:
    return ReviewQueueItemResponse(
        review_id=review.id,
        insight_id=insight.id,
        change_id=change.id,
        competitor_id=competitor.id,
        competitor_name=competitor.name,
        tracked_page_id=page.id,
        source_url=page.url,
        page_type=page.page_type,
        before_text=change.removed_text,
        after_text=change.added_text,
        diff_text=change.diff_text,
        summary=insight.summary,
        category=insight.category,
        importance=insight.importance,
        evidence_quote=insight.evidence_quote,
        is_verified=insight.is_verified,
        analysis_status=insight.analysis_status,
        model_used=insight.model_used,
        decision=review.decision,
        edited_summary=review.edited_summary,
        original_ai_text=review.original_ai_text,
        reviewer_id=review.reviewer_id,
        reviewer_name=review.reviewer_name,
        notes=review.notes,
        reviewed_at=review.reviewed_at,
        detected_at=change.detected_at,
    )


@router.get("/api/reviews", response_model=List[ReviewQueueItemResponse])
def list_review_queue(
    decision: Optional[str] = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_read_db),
) -> List[ReviewQueueItemResponse]:
    """List review queue items owned by the authenticated user."""
    stmt = (
        select(Review, Insight, Change, TrackedPage, Competitor)
        .join(Insight, Review.insight_id == Insight.id)
        .join(Change, Insight.change_id == Change.id)
        .join(TrackedPage, Change.tracked_page_id == TrackedPage.id)
        .join(Competitor, TrackedPage.competitor_id == Competitor.id)
        .where(Review.user_id == current_user.id)
    )
    if decision and decision != "all":
        stmt = stmt.where(Review.decision == decision)

    rows = db.execute(
        stmt.order_by(Change.detected_at.desc(), Review.id.desc())
    ).all()
    return [_to_review_item(rev, ins, chg, pg, comp) for rev, ins, chg, pg, comp in rows]


@router.post("/api/reviews/{insight_id}/decide", response_model=ReviewQueueItemResponse)
def decide_review(
    insight_id: int,
    payload: ReviewDecisionRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ReviewQueueItemResponse:
    """Approve, edit, or reject an AI finding, saving reviewer, time, and original AI text."""
    row = db.execute(
        select(Review, Insight, Change, TrackedPage, Competitor)
        .join(Insight, Review.insight_id == Insight.id)
        .join(Change, Insight.change_id == Change.id)
        .join(TrackedPage, Change.tracked_page_id == TrackedPage.id)
        .join(Competitor, TrackedPage.competitor_id == Competitor.id)
        .where(
            Insight.id == insight_id,
            Review.user_id == current_user.id,
        )
    ).first()

    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Review item not found.",
        )

    review, insight, change, page, competitor = row

    # Always preserve the original AI summary before any founder edit.
    if review.original_ai_text is None:
        review.original_ai_text = insight.summary

    review.decision = payload.decision
    review.edited_summary = (
        payload.edited_summary if payload.decision == "edited" else None
    )
    review.notes = payload.notes.strip() if payload.notes else None
    review.reviewer_id = current_user.id
    review.reviewer_name = current_user.full_name or current_user.email
    review.reviewed_at = datetime.now(timezone.utc)

    change.status = payload.decision
    db.commit()
    db.refresh(review)
    db.refresh(change)
    invalidate_user_cache(current_user.id)

    logger.info(
        "Review decision recorded",
        extra={
            "user_id": current_user.id,
            "insight_id": insight.id,
            "decision": review.decision,
        },
    )
    return _to_review_item(review, insight, change, page, competitor)
