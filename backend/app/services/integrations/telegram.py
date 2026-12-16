"""Telegram approvals: pending findings arrive with Approve / Reject buttons.

Linking: the app shows a one-time code; the founder sends ``/start <code>`` to
the bot, which links that chat to their account. Uses long polling, so it
works on a laptop with no public URL (run ``python -m app.workers.notifier``).
"""

import hashlib
import hmac
from typing import Any, Dict, Optional

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.logging import get_logger
from app.models.user import User
from app.services.integrations.notify import finding_text, is_public_url, log_sent, pending_findings

logger = get_logger(__name__)
CHANNEL = "telegram"


def is_enabled(settings: Optional[Settings] = None) -> bool:
    return bool((settings or get_settings()).telegram_bot_token.strip())


def _api(settings: Settings, method: str) -> str:
    return f"{settings.telegram_api_base.rstrip('/')}/bot{settings.telegram_bot_token.strip()}/{method}"


def link_code(user_id: int, settings: Optional[Settings] = None) -> str:
    cfg = settings or get_settings()
    sig = hmac.new(cfg.jwt_secret_key.encode(), f"tg:{user_id}".encode(), hashlib.sha256).hexdigest()[:10]
    return f"{user_id}-{sig}"


def verify_link_code(code: str, settings: Optional[Settings] = None) -> Optional[int]:
    try:
        uid = int(code.split("-", 1)[0])
    except (ValueError, IndexError):
        return None
    return uid if hmac.compare_digest(link_code(uid, settings), code.strip()) else None


def call(client: httpx.Client, settings: Settings, method: str, payload: Dict[str, Any]) -> Dict[str, Any]:
    resp = client.post(_api(settings, method), json=payload, timeout=35)
    data = resp.json() if resp.content else {}
    if not data.get("ok"):
        raise RuntimeError(f"Telegram {method} failed: {data.get('description') or resp.status_code}")
    return data.get("result") or {}


def bot_username(client: httpx.Client, settings: Settings) -> str:
    return str(call(client, settings, "getMe", {}).get("username") or "")


def send_pending(db: Session, client: httpx.Client, settings: Settings) -> int:
    """Send each linked founder their new pending findings, with decision buttons."""
    sent = 0
    users = db.scalars(select(User).where(User.telegram_chat_id.is_not(None))).all()
    for user in users:
        for insight, competitor, page in pending_findings(db, user.id, CHANNEL):
            keyboard = [[
                {"text": "Approve", "callback_data": f"a:{insight.id}"},
                {"text": "Reject", "callback_data": f"r:{insight.id}"},
            ]]
            if is_public_url(settings.app_public_url):
                keyboard.append([{"text": "Edit in SignalDesk", "url": settings.app_public_url}])
            try:
                msg = call(client, settings, "sendMessage", {
                    "chat_id": user.telegram_chat_id,
                    "text": finding_text(insight, competitor, page),
                    "reply_markup": {"inline_keyboard": keyboard},
                    "disable_web_page_preview": True,
                })
            except Exception as exc:
                logger.warning("Telegram send failed", extra={"user_id": user.id, "error": str(exc)})
                break
            if log_sent(db, user.id, CHANNEL, insight.id, str(msg.get("message_id") or "")):
                sent += 1
    return sent


def handle_update(db: Session, client: httpx.Client, settings: Settings, update: Dict[str, Any]) -> Optional[str]:
    """Process one Telegram update. Returns a short description for logs/tests."""
    from app.api.routes.reviews import apply_review_decision

    message = update.get("message") or {}
    text = str(message.get("text") or "").strip()
    if text.startswith("/start"):
        chat_id = str((message.get("chat") or {}).get("id") or "")
        code = text.split(maxsplit=1)[1] if " " in text else ""
        user_id = verify_link_code(code, settings) if code else None
        user = db.get(User, user_id) if user_id else None
        if not user or not chat_id:
            call(client, settings, "sendMessage", {"chat_id": chat_id, "text": "That link code is not valid. Copy it again from SignalDesk → Integrations."})
            return "link_failed"
        user.telegram_chat_id = chat_id
        db.commit()
        call(client, settings, "sendMessage", {
            "chat_id": chat_id,
            "text": "Connected. New findings will arrive here, and you can approve or reject them with one tap.",
        })
        return "linked"

    query = update.get("callback_query")
    if not query:
        return None
    chat_id = str(((query.get("message") or {}).get("chat") or {}).get("id") or "")
    data = str(query.get("data") or "")
    user = db.scalar(select(User).where(User.telegram_chat_id == chat_id)) if chat_id else None
    action, _, raw_id = data.partition(":")
    decision = {"a": "approved", "r": "rejected"}.get(action)
    if not user or not decision or not raw_id.isdigit():
        call(client, settings, "answerCallbackQuery", {"callback_query_id": query.get("id"), "text": "Not allowed."})
        return "ignored"
    result = apply_review_decision(db, user, int(raw_id), decision=decision, notes="Decided in Telegram")
    label = "Approved" if decision == "approved" else "Rejected"
    call(client, settings, "answerCallbackQuery", {
        "callback_query_id": query.get("id"),
        "text": f"{label}." if result else "Finding not found.",
    })
    if result:
        original = str((query.get("message") or {}).get("text") or "")
        try:
            call(client, settings, "editMessageText", {
                "chat_id": chat_id,
                "message_id": (query.get("message") or {}).get("message_id"),
                "text": f"{original}\n\n{label} by you.",
            })
        except Exception:
            pass
    return decision if result else "not_found"
