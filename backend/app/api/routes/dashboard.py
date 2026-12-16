from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Dict

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.db.session import get_read_db
from app.models.change import Change
from app.models.competitor import Competitor
from app.models.insight import Insight
from app.models.review import Review
from app.models.snapshot import Snapshot
from app.models.tracked_page import TrackedPage
from app.models.user import User
from app.schemas.dashboard import (
    DashboardActivityPoint,
    DashboardCounts,
    DashboardRecentChange,
    DashboardResponse,
    DashboardWarning,
)
from app.services.cache import cache_client

router = APIRouter(tags=["dashboard"])

_WARNING_STATUSES = ("warning", "blocked_url", "blocked_robots")


@router.get("/api/dashboard", response_model=DashboardResponse)
def get_dashboard(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_read_db),
) -> DashboardResponse:
    """Return user-scoped KPI counts, recent changes, page warnings, and 14-day activity."""
    cache_key = f"signaldesk:cache:dashboard:{current_user.id}"
    cached = cache_client.get_json(cache_key)
    if cached is not None:
        return DashboardResponse.model_validate(cached)
    competitors_count = (
        db.scalar(
            select(func.count(Competitor.id)).where(Competitor.user_id == current_user.id)
        )
        or 0
    )
    tracked_pages_count = (
        db.scalar(
            select(func.count(TrackedPage.id)).where(
                TrackedPage.user_id == current_user.id
            )
        )
        or 0
    )
    changes_count = (
        db.scalar(select(func.count(Change.id)).where(Change.user_id == current_user.id))
        or 0
    )
    pending_reviews_count = (
        db.scalar(
            select(func.count(Review.id)).where(
                Review.user_id == current_user.id,
                Review.decision == "pending",
            )
        )
        or 0
    )
    approved_count = (
        db.scalar(
            select(func.count(Review.id)).where(
                Review.user_id == current_user.id,
                Review.decision.in_(["approved", "edited"]),
            )
        )
        or 0
    )

    warning_rows = db.execute(
        select(TrackedPage, Competitor)
        .join(Competitor, TrackedPage.competitor_id == Competitor.id)
        .where(
            TrackedPage.user_id == current_user.id,
            (TrackedPage.last_status.in_(_WARNING_STATUSES))
            | (TrackedPage.last_warning.is_not(None)),
        )
        .order_by(TrackedPage.last_checked_at.desc(), TrackedPage.id.desc())
    ).all()
    warnings = [
        DashboardWarning(
            page_id=pg.id,
            competitor_id=comp.id,
            competitor_name=comp.name,
            url=pg.url,
            last_status=pg.last_status or "warning",
            last_warning=pg.last_warning,
            last_checked_at=pg.last_checked_at,
        )
        for pg, comp in warning_rows
    ]

    recent_rows = db.execute(
        select(Change, TrackedPage, Competitor, Insight, Review)
        .join(TrackedPage, Change.tracked_page_id == TrackedPage.id)
        .join(Competitor, TrackedPage.competitor_id == Competitor.id)
        .outerjoin(Insight, Insight.change_id == Change.id)
        .outerjoin(Review, Review.insight_id == Insight.id)
        .where(Change.user_id == current_user.id)
        .order_by(Change.detected_at.desc(), Change.id.desc())
        .limit(10)
    ).all()
    recent_changes = [
        DashboardRecentChange(
            change_id=chg.id,
            insight_id=ins.id if ins else None,
            competitor_name=comp.name,
            source_url=pg.url,
            summary=(
                rev.edited_summary
                if rev and rev.decision == "edited" and rev.edited_summary
                else (ins.summary if ins else None)
            ),
            category=ins.category if ins else None,
            importance=ins.importance if ins else None,
            analysis_status=ins.analysis_status if ins else None,
            is_verified=ins.is_verified if ins else False,
            decision=rev.decision if rev else "pending",
            detected_at=chg.detected_at,
        )
        for chg, pg, comp, ins, rev in recent_rows
    ]

    # Build 14-day activity series (changes + snapshots per UTC date)
    today = datetime.now(timezone.utc).date()
    start_date = today - timedelta(days=13)
    start_dt = datetime.combine(start_date, datetime.min.time(), tzinfo=timezone.utc)

    change_buckets: Dict[str, int] = defaultdict(int)
    snapshot_buckets: Dict[str, int] = defaultdict(int)

    for detected_at in db.scalars(
        select(Change.detected_at).where(
            Change.user_id == current_user.id,
            Change.detected_at >= start_dt,
        )
    ).all():
        change_buckets[detected_at.date().isoformat()] += 1

    for fetched_at in db.scalars(
        select(Snapshot.fetched_at).where(
            Snapshot.user_id == current_user.id,
            Snapshot.fetched_at >= start_dt,
        )
    ).all():
        snapshot_buckets[fetched_at.date().isoformat()] += 1

    activity = []
    for offset in range(14):
        day_str = (start_date + timedelta(days=offset)).isoformat()
        activity.append(
            DashboardActivityPoint(
                date=day_str,
                changes=change_buckets[day_str],
                snapshots=snapshot_buckets[day_str],
            )
        )

    result = DashboardResponse(
        counts=DashboardCounts(
            competitors_count=competitors_count,
            tracked_pages_count=tracked_pages_count,
            changes_count=changes_count,
            pending_reviews_count=pending_reviews_count,
            approved_count=approved_count,
            warnings_count=len(warnings),
        ),
        recent_changes=recent_changes,
        warnings=warnings,
        activity=activity,
    )
    cache_client.set_json(cache_key, result.model_dump(mode="json"))
    return result
