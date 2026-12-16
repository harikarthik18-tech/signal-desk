"""Notifier worker: Telegram approvals + Slack alerts.

Run alongside the API:  python -m app.workers.notifier
Long-polls Telegram for button taps and /start links, and every minute sends
new pending findings to linked Telegram chats and Slack webhooks.
"""

import time

import httpx

from app.core.config import get_settings
from app.core.logging import configure_logging, get_logger
from app.db.session import SessionLocal
from app.services.integrations import slack, telegram

logger = get_logger("signaldesk.notifier")


def run_forever() -> None:  # pragma: no cover - long-running loop
    settings = get_settings()
    configure_logging(settings.log_level)
    if not telegram.is_enabled(settings) and not slack.is_enabled(settings):
        logger.info("No TELEGRAM_BOT_TOKEN or SLACK_WEBHOOK_URL set; notifier has nothing to do.")
    offset = 0
    last_push = 0.0
    with httpx.Client() as client:
        while True:
            try:
                if telegram.is_enabled(settings):
                    updates = client.post(
                        f"{settings.telegram_api_base.rstrip('/')}/bot{settings.telegram_bot_token.strip()}/getUpdates",
                        json={"offset": offset, "timeout": 25, "allowed_updates": ["message", "callback_query"]},
                        timeout=35,
                    ).json().get("result") or []
                    for update in updates:
                        offset = max(offset, int(update.get("update_id", 0)) + 1)
                        with SessionLocal() as db:
                            telegram.handle_update(db, client, settings, update)
                else:
                    time.sleep(25)
                if time.time() - last_push > 60:
                    with SessionLocal() as db:
                        if telegram.is_enabled(settings):
                            telegram.send_pending(db, client, settings)
                        slack.send_pending(db, client, settings)
                    last_push = time.time()
            except Exception as exc:
                logger.warning("Notifier loop error", extra={"error": str(exc)})
                time.sleep(5)


if __name__ == "__main__":  # pragma: no cover
    run_forever()
