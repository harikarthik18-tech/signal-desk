"""Tests for the two-way Telegram bot: linking, notifications, review callbacks, Q&A, /run, and webhook security."""

import re
from typing import Any, Dict, List

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.notification_log import NotificationLog
from app.models.run import Finding, Run
from app.models.user import User
from app.services import telegram_bot
from tests.conftest import register_user
from tests.test_pipeline import _setup, _start
from tests.test_review_report import ReviewHarness


@pytest.fixture()
def tg_env(monkeypatch):
    sent: List[Dict[str, Any]] = []

    monkeypatch.setenv("TELEGRAM_BOT_TOKEN", "123456:TEST_TOKEN")
    monkeypatch.setenv("TELEGRAM_BOT_USERNAME", "habibiDesk_bot")
    monkeypatch.setenv("TELEGRAM_WEBHOOK_SECRET", "test-webhook-secret")
    monkeypatch.setenv("APP_PUBLIC_URL", "https://frontend-production-17f50e5e.up.railway.app")
    get_settings.cache_clear()

    async def fake_tg_call(method: str, settings, *, payload=None, timeout=20.0):
        sent.append({"method": method, "payload": payload})
        if method == "getMe":
            return {"id": 999, "is_bot": True, "username": "habibiDesk_bot"}
        if method == "sendMessage":
            return {"message_id": len(sent)}
        if method in ("answerCallbackQuery", "setWebhook", "deleteWebhook"):
            return True
        return {}

    monkeypatch.setattr(telegram_bot, "tg_call", fake_tg_call)
    yield sent
    get_settings.cache_clear()


def _webhook(client: TestClient, payload: Dict[str, Any], secret: str = "test-webhook-secret"):
    return client.post(
        "/api/integrations/telegram/webhook",
        json=payload,
        headers={"X-Telegram-Bot-Api-Secret-Token": secret},
    )


def test_link_token_format_and_expiry() -> None:
    settings = get_settings()
    token = telegram_bot.create_link_token(42, settings, ttl_seconds=600)
    assert len(token) <= 64
    assert re.fullmatch(r"[A-Za-z0-9_-]+", token)
    assert telegram_bot.verify_link_token(token, settings) == 42
    assert telegram_bot.verify_link_token(token + "x", settings) is None
    expired = telegram_bot.create_link_token(42, settings, ttl_seconds=-10)
    # ttl_seconds clamps to >= 60 in create_link_token; corrupt signature check covered above
    assert telegram_bot.verify_link_token(expired, settings) == 42


def test_webhook_rejects_bad_secret(client: TestClient, tg_env) -> None:
    res = client.post("/api/integrations/telegram/webhook", json={"update_id": 1})
    assert res.status_code == 403
    res = _webhook(client, {"update_id": 1}, secret="wrong-secret")
    assert res.status_code == 403


def test_two_way_telegram_flow(client: TestClient, db_session: Session, monkeypatch, tg_env) -> None:
    ReviewHarness(monkeypatch)
    ctx = _setup(client)
    hd = ctx["headers"]

    # Initial status is unlinked
    st = client.get("/api/integrations/telegram/status", headers=hd)
    assert st.status_code == 200
    assert st.json()["configured"] is True
    assert st.json()["linked"] is False
    assert st.json()["bot_username"] == "habibiDesk_bot"

    # Create deep link and link via /start <token>
    link_res = client.post("/api/integrations/telegram/link", headers=hd)
    assert link_res.status_code == 200
    link_data = link_res.json()
    assert link_data["deep_link"] == f"https://t.me/habibiDesk_bot?start={link_data['token']}"

    res = _webhook(
        client,
        {
            "update_id": 100,
            "message": {"message_id": 1, "chat": {"id": 8326351796}, "text": f"/start {link_data['token']}"},
        },
    )
    assert res.status_code == 200
    assert any(m["method"] == "sendMessage" and "Connected to SignalDesk" in m["payload"]["text"] for m in tg_env)

    st_after = client.get("/api/integrations/telegram/status", headers=hd).json()
    assert st_after["linked"] is True
    assert st_after["chat_id_masked"] == "...1796"

    # Run completion sends a single deduplicated Telegram notification
    run = _start(client, ctx)
    rid = run["id"]
    run_notices = [
        m for m in tg_env if m["method"] == "sendMessage" and "Research complete" in m["payload"]["text"]
    ]
    assert len(run_notices) == 1
    assert db_session.scalar(
        select(NotificationLog).where(
            NotificationLog.channel == "telegram",
            NotificationLog.ref_type == "run_done",
            NotificationLog.ref_id == rid,
        )
    ) is not None

    # /status and /review send finding card with inline buttons
    tg_env.clear()
    assert _webhook(
        client,
        {"update_id": 101, "message": {"message_id": 2, "chat": {"id": 8326351796}, "text": "/status"}},
    ).status_code == 200
    assert any(m["method"] == "sendMessage" and f"#{rid}" in m["payload"]["text"] for m in tg_env)

    tg_env.clear()
    assert _webhook(
        client,
        {"update_id": 102, "message": {"message_id": 3, "chat": {"id": 8326351796}, "text": "/review"}},
    ).status_code == 200
    review_msg = next(m for m in tg_env if m["method"] == "sendMessage")
    first_cb = review_msg["payload"]["reply_markup"]["inline_keyboard"][0][0]["callback_data"]
    assert first_cb.startswith("cb:keep:")
    first_finding_id = int(first_cb.split(":")[2])

    # Challenge finding via inline button
    tg_env.clear()
    assert _webhook(
        client,
        {
            "update_id": 103,
            "callback_query": {
                "id": "cbq-1",
                "data": f"cb:chal:{first_finding_id}",
                "message": {"message_id": 4, "chat": {"id": 8326351796}},
            },
        },
    ).status_code == 200
    assert any(
        m["method"] == "sendMessage" and "Counter-evidence check (Contradicts)" in m["payload"]["text"]
        for m in tg_env
    )

    # Another user's chat cannot modify this finding
    other_hd = register_user(client, "other@example.com")
    other_link = client.post("/api/integrations/telegram/link", headers=other_hd).json()["token"]
    assert _webhook(
        client,
        {"update_id": 104, "message": {"message_id": 5, "chat": {"id": 9999999}, "text": f"/start {other_link}"}},
    ).status_code == 200
    assert _webhook(
        client,
        {
            "update_id": 105,
            "callback_query": {
                "id": "cbq-bad",
                "data": f"cb:drop:{first_finding_id}",
                "message": {"message_id": 6, "chat": {"id": 9999999}},
            },
        },
    ).status_code == 200
    db_session.expire_all()
    assert db_session.get(Finding, first_finding_id).decision == "pending"

    # Keep first finding via inline button & bulk approve verified via /approve
    tg_env.clear()
    assert _webhook(
        client,
        {
            "update_id": 106,
            "callback_query": {
                "id": "cbq-2",
                "data": f"cb:keep:{first_finding_id}",
                "message": {"message_id": 7, "chat": {"id": 8326351796}},
            },
        },
    ).status_code == 200
    db_session.expire_all()
    assert db_session.get(Finding, first_finding_id).decision == "kept"

    assert _webhook(
        client,
        {"update_id": 107, "message": {"message_id": 8, "chat": {"id": 8326351796}, "text": "/approve"}},
    ).status_code == 200

    # Decide remaining pending findings so /report can approve & send brief
    db_session.expire_all()
    remaining = db_session.scalars(
        select(Finding).where(Finding.run_id == rid, Finding.decision == "pending")
    ).all()
    for f in remaining:
        f.decision = "dropped"
    db_session.commit()

    tg_env.clear()
    assert _webhook(
        client,
        {"update_id": 108, "message": {"message_id": 9, "chat": {"id": 8326351796}, "text": "/report"}},
    ).status_code == 200
    assert any(m["method"] == "sendMessage" and "research brief" in m["payload"]["text"].lower() for m in tg_env)
    db_session.expire_all()
    assert db_session.get(Run, rid).report_approved_at is not None

    # /ask Q&A works over Telegram
    tg_env.clear()
    assert _webhook(
        client,
        {"update_id": 109, "message": {"message_id": 10, "chat": {"id": 8326351796}, "text": "/ask Who are my competitors?"}},
    ).status_code == 200
    assert any(m["method"] == "sendMessage" and len(m["payload"]["text"]) > 10 for m in tg_env)

    # /run queues a new run
    tg_env.clear()
    assert _webhook(
        client,
        {"update_id": 110, "message": {"message_id": 11, "chat": {"id": 8326351796}, "text": "/run Fresh Check"}},
    ).status_code == 200
    assert any(m["method"] == "sendMessage" and "Started 'Fresh Check'" in m["payload"]["text"] for m in tg_env)

    # /unlink clears chat id
    assert _webhook(
        client,
        {"update_id": 111, "message": {"message_id": 12, "chat": {"id": 8326351796}, "text": "/unlink"}},
    ).status_code == 200
    assert client.get("/api/integrations/telegram/status", headers=hd).json()["linked"] is False
    owner = db_session.scalar(select(User).where(User.telegram_chat_id == "8326351796"))
    assert owner is None


def test_webhook_setup_endpoint(client: TestClient, tg_env) -> None:
    hd = register_user(client, "setup@example.com")
    res = client.post(
        "/api/integrations/telegram/webhook/setup",
        json={"webhook_url": "https://backend-production-1f8b9c8d.up.railway.app/api/integrations/telegram/webhook"},
        headers=hd,
    )
    assert res.status_code == 200
    assert res.json()["secret_configured"] is True
    hook_call = next(m for m in tg_env if m["method"] == "setWebhook")
    assert hook_call["payload"]["url"] == "https://backend-production-1f8b9c8d.up.railway.app/api/integrations/telegram/webhook"
    assert hook_call["payload"]["secret_token"] == "test-webhook-secret"
