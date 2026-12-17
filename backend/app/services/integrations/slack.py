"""Slack notifications through an incoming webhook (notify-only).

Slack buttons need a public HTTPS endpoint, so decisions happen in the app or
in Telegram; Slack messages link back to the Human Review Center.
"""

from typing import Optional

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.logging import get_logger
from app.models.user import User
from app.services.integrations.notify import finding_text, is_public_url, log_sent, pending_findings

logger = get_logger(__name__)
CHANNEL = "slack"


def webhook_for(user: User, settings: Settings) -> str:
    personal = (user.alert_webhook_url or "").strip()
    if personal.startswith("https://hooks.slack.com/"):
        return personal
    return settings.slack_webhook_url.strip()


def is_enabled(settings: Optional[Settings] = None) -> bool:
    return bool((settings or get_settings()).slack_webhook_url.strip())


def send_pending(db: Session, client: httpx.Client, settings: Settings) -> int:
    sent = 0
    for user in db.scalars(select(User).where(User.is_active.is_(True))).all():
        url = webhook_for(user, settings)
        if not url:
            continue
        for insight, competitor, page in pending_findings(db, user.id, CHANNEL, limit=5):
            text = finding_text(insight, competitor, page)
            if is_public_url(settings.app_public_url):
                text += f"\n<{settings.app_public_url}|Review in SignalDesk>"
            else:
                text += "\nOpen SignalDesk → Human Review Center to decide."
            try:
                resp = client.post(url, json={"text": text}, timeout=10)
                resp.raise_for_status()
            except Exception as exc:
                logger.warning("Slack send failed", extra={"user_id": user.id, "error": str(exc)})
                break
            if log_sent(db, user.id, CHANNEL, insight.id):
                sent += 1
    return sent
