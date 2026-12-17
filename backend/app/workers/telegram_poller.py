"""Local long-polling worker for the two-way Telegram bot.

Run standalone during local development:
    python -m app.workers.telegram_poller

Or automatically inside FastAPI lifespan when ``TELEGRAM_POLLING_ENABLED=true``.
"""

import asyncio
from typing import Optional

from app.core.config import Settings, get_settings
from app.core.logging import configure_logging, get_logger
from app.db.session import get_session_factory
from app.services.telegram_bot import (
    TelegramBotError,
    delete_webhook,
    handle_update,
    spawn_background_run,
    tg_call,
)

logger = get_logger("signaldesk.telegram.poller")


async def run_polling_loop(
    settings: Optional[Settings] = None,
    *,
    poll_timeout: int = 25,
) -> None:
    """Poll Telegram Bot API `getUpdates` continuously until cancelled."""
    cfg = settings or get_settings()
    if not (cfg.telegram_bot_token or "").strip():
        logger.info("Telegram polling skipped: TELEGRAM_BOT_TOKEN is not configured.")
        return

    factory = get_session_factory()
    # Ensure no webhook blocks getUpdates during local polling.
    try:
        await delete_webhook(cfg, drop_pending_updates=False)
    except TelegramBotError as exc:
        logger.warning("Telegram deleteWebhook before polling failed: %s", exc)

    offset = 0
    logger.info("Telegram bot polling started.")
    try:
        while True:
            try:
                updates = await tg_call(
                    "getUpdates",
                    cfg,
                    payload={
                        "offset": offset,
                        "timeout": poll_timeout,
                        "allowed_updates": ["message", "callback_query"],
                    },
                    timeout=float(poll_timeout) + 10.0,
                )
                if isinstance(updates, list):
                    for update in updates:
                        uid = update.get("update_id")
                        if isinstance(uid, int) and uid >= offset:
                            offset = uid + 1
                        with factory() as db:
                            await handle_update(
                                db,
                                update,
                                cfg,
                                spawn_run=lambda run_id: spawn_background_run(run_id, factory, cfg),
                            )
            except asyncio.CancelledError:
                raise
            except TelegramBotError as exc:
                logger.warning("Telegram polling error: %s", exc)
                await asyncio.sleep(5.0)
            except Exception as exc:
                logger.exception("Unexpected error in Telegram polling loop: %s", exc)
                await asyncio.sleep(5.0)
    except asyncio.CancelledError:
        logger.info("Telegram bot polling stopped.")


async def _main() -> None:
    settings = get_settings()
    configure_logging(settings.log_level)
    await run_polling_loop(settings)


if __name__ == "__main__":
    asyncio.run(_main())
