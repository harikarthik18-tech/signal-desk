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
from app.models.review_event import ReviewEvent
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
    db=None,
) -> ReviewQueueItemResponse:
    screenshot_url = None
    if db is not None:
        try:
            from app.models.snapshot import Snapshot
            from app.services.screenshot import screenshot_url_for_snapshot

            snap = db.scalar(select(Snapshot).where(Snapshot.id == change.current_snapshot_id))
            screenshot_url = screenshot_url_for_snapshot(snap)
        except Exception:
            screenshot_url = None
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
        screenshot_url=screenshot_url,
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
    return [_to_review_item(rev, ins, chg, pg, comp, db=db) for rev, ins, chg, pg, comp in rows]


@router.post("/api/reviews/{insight_id}/decide", response_model=ReviewQueueItemResponse)
def decide_review(
    insight_id: int,
    payload: ReviewDecisionRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ReviewQueueItemResponse:
    """Approve, edit, or reject an AI finding, saving reviewer, time, and original AI text."""
    result = apply_review_decision(
        db,
        current_user,
        insight_id,
        decision=payload.decision,
        edited_summary=payload.edited_summary,
        notes=payload.notes,
    )
    if result is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Review item not found.",
        )
    review, insight, change, page, competitor = result
    return _to_review_item(review, insight, change, page, competitor, db=db)


def apply_review_decision(
    db: Session,
    current_user: User,
    insight_id: int,
    *,
    decision: str,
    edited_summary: Optional[str] = None,
    notes: Optional[str] = None,
):
    """Record a founder decision (used by the API and by Telegram approvals).

    Returns (review, insight, change, page, competitor) or None if not found.
    """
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
        return None

    review, insight, change, page, competitor = row

    # Always preserve the original AI summary before any founder edit.
    if review.original_ai_text is None:
        review.original_ai_text = insight.summary

    review.decision = decision
    review.edited_summary = (
        edited_summary if decision == "edited" else None
    )
    review.notes = notes.strip() if notes else None
    review.reviewer_id = current_user.id
    review.reviewer_name = current_user.full_name or current_user.email
    review.reviewed_at = datetime.now(timezone.utc)

    change.status = decision

    # Immutable audit history: append (never mutate) one event per decision.
    db.add(
        ReviewEvent(
            review_id=review.id,
            insight_id=insight.id,
            user_id=current_user.id,
            actor_id=current_user.id,
            decision=review.decision,
            edited_summary=review.edited_summary,
            notes=review.notes,
        )
    )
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
    return review, insight, change, page, competitor


def _event_to_dict(event: ReviewEvent) -> dict:
    return {
        "id": event.id,
        "review_id": event.review_id,
        "insight_id": event.insight_id,
        "user_id": event.user_id,
        "actor_id": event.actor_id,
        "reviewer_id": event.actor_id,
        "decision": event.decision,
        "edited_summary": event.edited_summary,
        "notes": event.notes,
        "created_at": event.created_at.isoformat() if event.created_at else None,
    }


@router.get("/api/reviews/{insight_id}/events")
@router.get("/api/reviews/{insight_id}/history")
def list_review_events(
    insight_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_read_db),
) -> List[dict]:
    """List the immutable decision history for a review/insight owned by the user.

    The path id is the insight id (matching the ``decide`` endpoint);
    if no such insight exists for the user it is also accepted as a
    review id so callers holding only a ``review_id`` can list events.
    """
    review = db.scalar(
        select(Review).where(
            Review.insight_id == insight_id,
            Review.user_id == current_user.id,
        )
    )
    if review is not None:
        stmt = (
            select(ReviewEvent)
            .where(
                ReviewEvent.review_id == review.id,
                ReviewEvent.user_id == current_user.id,
            )
            .order_by(ReviewEvent.created_at.asc(), ReviewEvent.id.asc())
        )
    else:
        review_by_id = db.scalar(
            select(Review).where(
                Review.id == insight_id,
                Review.user_id == current_user.id,
            )
        )
        if review_by_id is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Review item not found.",
            )
        stmt = (
            select(ReviewEvent)
            .where(
                ReviewEvent.review_id == review_by_id.id,
                ReviewEvent.user_id == current_user.id,
            )
            .order_by(ReviewEvent.created_at.asc(), ReviewEvent.id.asc())
        )
    events = db.scalars(stmt).all()
    return [_event_to_dict(event) for event in events]
