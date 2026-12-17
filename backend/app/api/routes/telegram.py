"""Routes for two-way Telegram bot linking, status, and webhook ingestion."""

import hmac
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_writable_user
from app.core.config import Settings, get_settings
from app.db.session import get_db, get_session_factory
from app.models.user import User
from app.services import telegram_bot

router = APIRouter(prefix="/api/integrations/telegram", tags=["telegram"])


class WebhookSetupIn(BaseModel):
    webhook_url: Optional[str] = Field(default=None, max_length=500)


@router.get("/status")
async def get_telegram_status(
    current_user: User = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Dict[str, Any]:
    configured = bool((settings.telegram_bot_token or "").strip())
    username = await telegram_bot.resolve_bot_username(settings) if configured else None
    chat_id = current_user.telegram_chat_id
    masked_chat = (f"...{chat_id[-4:]}" if len(chat_id) > 4 else chat_id) if chat_id else None
    return {
        "configured": configured,
        "linked": bool(chat_id),
        "chat_id_masked": masked_chat,
        "bot_username": username,
        "polling_enabled": bool(settings.telegram_polling_enabled),
    }


@router.post("/link")
async def create_telegram_link(
    current_user: User = Depends(get_writable_user),
    settings: Settings = Depends(get_settings),
) -> Dict[str, Any]:
    if not (settings.telegram_bot_token or "").strip():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Telegram bot token is not configured on this server.",
        )
    token = telegram_bot.create_link_token(current_user.id, settings)
    username = await telegram_bot.resolve_bot_username(settings)
    deep_link = f"https://t.me/{username}?start={token}" if username else None
    return {
        "token": token,
        "bot_username": username,
        "deep_link": deep_link,
        "expires_in": telegram_bot.LINK_TTL_SECONDS,
    }


@router.delete("/link")
def unlink_telegram(
    current_user: User = Depends(get_writable_user),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    current_user.telegram_chat_id = None
    db.commit()
    return {"linked": False}


@router.post("/webhook/setup")
async def setup_telegram_webhook(
    request: Request,
    payload: WebhookSetupIn = WebhookSetupIn(),
    _current_user: User = Depends(get_writable_user),
    settings: Settings = Depends(get_settings),
) -> Dict[str, Any]:
    """Register the HTTPS webhook URL with Telegram using the configured secret token."""
    if not (settings.telegram_bot_token or "").strip():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Telegram bot token is not configured.",
        )
    target = (payload.webhook_url or "").strip()
    if not target:
        base = str(request.base_url).rstrip("/")
        if base.startswith("http://"):
            base = "https://" + base[len("http://"):]
        target = f"{base}/api/integrations/telegram/webhook"
    try:
        return await telegram_bot.set_webhook(target, settings)
    except telegram_bot.TelegramBotError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc))


@router.post("/webhook")
async def receive_telegram_webhook(
    update: Dict[str, Any],
    secret_token: Optional[str] = Header(default=None, alias="X-Telegram-Bot-Api-Secret-Token"),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
    factory=Depends(get_session_factory),
) -> Dict[str, bool]:
    expected = settings.resolved_telegram_webhook_secret()
    if not expected or not secret_token or not hmac.compare_digest(secret_token, expected):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Invalid Telegram webhook secret.")
    await telegram_bot.handle_update(
        db,
        update,
        settings,
        spawn_run=lambda run_id: telegram_bot.spawn_background_run(run_id, factory, settings),
    )
    return {"ok": True}
