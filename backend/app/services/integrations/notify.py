"""Shared helpers for outbound notifications (Telegram, Slack)."""

from typing import List, Optional, Tuple
from urllib.parse import urlparse

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.change import Change
from app.models.competitor import Competitor
from app.models.insight import Insight
from app.models.notification_log import NotificationLog
from app.models.review import Review
from app.models.tracked_page import TrackedPage


def is_public_url(url: str) -> bool:
    """Chat apps reject localhost links in buttons; only send real public URLs."""
    host = (urlparse(url or "").hostname or "").lower()
    return bool(host) and host not in {"localhost", "127.0.0.1", "0.0.0.0"} and not host.endswith(".local")


def pending_findings(db: Session, user_id: int, channel: str, limit: int = 10) -> List[Tuple[Insight, Competitor, TrackedPage]]:
    """Pending findings for a user that were not yet sent on ``channel``."""
    already = select(NotificationLog.ref_id).where(
        NotificationLog.channel == channel, NotificationLog.ref_type == "insight", NotificationLog.user_id == user_id
    )
    rows = db.execute(
        select(Insight, Competitor, TrackedPage)
        .join(Review, Review.insight_id == Insight.id)
        .join(Change, Insight.change_id == Change.id)
        .join(TrackedPage, Change.tracked_page_id == TrackedPage.id)
        .join(Competitor, TrackedPage.competitor_id == Competitor.id)
        .where(Review.user_id == user_id, Review.decision == "pending", Insight.id.not_in(already))
        .order_by(Insight.id.asc())
        .limit(limit)
    ).all()
    return [tuple(r) for r in rows]


def finding_text(insight: Insight, competitor: Competitor, page: TrackedPage) -> str:
    lines = [f"New finding · {competitor.name}", (insight.summary or "Change detected").strip()]
    if insight.evidence_quote:
        lines.append(f'Evidence: "{insight.evidence_quote.strip()[:300]}"')
    lines.append(f"Page: {page.url}")
    return "\n".join(lines)


def log_sent(db: Session, user_id: int, channel: str, ref_id: int, external_id: Optional[str] = None) -> bool:
    db.add(NotificationLog(user_id=user_id, channel=channel, ref_type="insight", ref_id=ref_id, external_id=external_id))
    try:
        db.commit()
        return True
    except IntegrityError:
        db.rollback()
        return False
