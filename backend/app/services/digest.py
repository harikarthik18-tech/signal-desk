import smtplib
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from typing import Optional

import httpx
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.logging import get_logger
from app.models.change import Change
from app.models.competitor import Competitor
from app.models.insight import Insight
from app.models.tracked_page import TrackedPage
from app.models.user import User

logger = get_logger(__name__)


def build_digest(db: Session, user: User, days: int = 7) -> dict:
    now = datetime.now(timezone.utc)
    cutoff = now - timedelta(days=days)
    stmt = (
        select(Insight, Change, TrackedPage, Competitor)
        .join(Change, Insight.change_id == Change.id)
        .join(TrackedPage, Change.tracked_page_id == TrackedPage.id)
        .join(Competitor, TrackedPage.competitor_id == Competitor.id)
        .where(
            Insight.user_id == user.id,
            func.lower(Insight.importance) == "high",
            Insight.created_at >= cutoff,
        )
        .order_by(Insight.created_at.desc(), Insight.id.desc())
        .limit(50)
    )
    rows = db.execute(stmt).all()
    items = []
    for insight, change, page, competitor in rows:
        items.append(
            {
                "competitor_name": competitor.name if competitor else None,
                "category": insight.category,
                "summary": insight.summary,
                "importance": insight.importance,
                "source_url": page.url if page else None,
                "detected_at": change.detected_at.isoformat() if change and change.detected_at else None,
            }
        )
    return {
        "user_email": user.email,
        "generated_at": now.isoformat(),
        "high_importance": items,
        "counts": {"high_importance": len(items), "total_high": len(items)},
        "total_high": len(items),
    }


def send_digest(db: Session, user: User, days: int = 7, settings: Optional[Settings] = None) -> dict:
    cfg = settings or get_settings()
    payload = build_digest(db, user, days=days)
    sent_via = []
    errors = []

    webhook_url = getattr(user, "alert_webhook_url", None)
    if webhook_url:
        # NOTE (SSRF residual): URL was validated at set-time, but DNS rebinding
        # between set-time and send-time could still resolve to a private IP.
        # Fully mitigating requires resolving/pinning at send time; errors are
        # captured here regardless.
        try:
            resp = httpx.post(webhook_url, json=payload, timeout=10)
            if 200 <= resp.status_code < 300:
                sent_via.append("webhook")
            else:
                errors.append(f"webhook returned HTTP {resp.status_code}")
        except Exception as exc:
            errors.append(f"webhook failed: {exc}")

    smtp_host = getattr(cfg, "smtp_host", "") or ""
    if smtp_host and getattr(user, "email", None):
        try:
            msg = EmailMessage()
            msg["Subject"] = "SignalDesk weekly digest"
            msg["From"] = getattr(cfg, "smtp_from", "") or getattr(cfg, "smtp_username", "") or "signaldesk@localhost"
            msg["To"] = user.email
            lines = [f"High-importance changes ({len(payload['high_importance'])}):"]
            for item in payload["high_importance"]:
                lines.append(
                    f"- [{item.get('competitor_name')}] {item.get('summary') or ''} "
                    f"({item.get('source_url') or ''})"
                )
            msg.set_content("\n".join(lines))
            with smtplib.SMTP(smtp_host, int(getattr(cfg, "smtp_port", 587) or 587), timeout=15) as server:
                if getattr(cfg, "smtp_use_tls", False):
                    server.starttls()
                if getattr(cfg, "smtp_username", ""):
                    server.login(cfg.smtp_username, getattr(cfg, "smtp_password", ""))
                server.send_message(msg)
            sent_via.append("email")
        except Exception as exc:
            errors.append(f"email failed: {exc}")

    skipped_reason = None
    if not sent_via and not webhook_url and not smtp_host:
        skipped_reason = "No alert webhook URL or SMTP server configured."
    elif not sent_via and errors:
        skipped_reason = "All configured channels failed."

    result = {"sent_via": sent_via, "errors": errors}
    if skipped_reason:
        result["skipped_reason"] = skipped_reason
    return result
