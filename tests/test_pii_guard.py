"""Tests for built-in PII detection guardrails across API and AI pipelines."""

import asyncio
import json

from fastapi.testclient import TestClient
import httpx
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.models.change import Change
from app.models.competitor import Competitor
from app.models.insight import Insight
from app.models.knowledge import ConversationMessage
from app.models.snapshot import Snapshot
from app.models.tracked_page import TrackedPage
from app.models.user import User
from app.services.ai_analyzer import analyze_change
from app.services.embeddings import embed_text
from app.services.extractor import hash_text
from app.services.integrations import langfuse
from app.services.pii_guard import PIIDetectedError, guard_text, scan_pii
from app.services.tavily import tavily_search
from tests.conftest import register_user

DB = "mysql+pymysql://u:p@localhost:3306/signaldesk_test"


def _cfg(**kw) -> Settings:
    return Settings(database_url=DB, **kw)


def test_pii_detector_handles_common_entities_and_avoids_false_positives() -> None:
    sample = (
        "Email alice.smith@acme.com, phone +1 (415) 555-2671, SSN 123-45-6789, "
        "card 4111-1111-1111-1111, IBAN DE89370400440532013000, PAN ABCPD1234F, "
        "IP 203.0.113.42, key gsk_1234567890abcdef1234, address 742 Evergreen St."
    )
    res = scan_pii(sample, settings=_cfg())
    assert res.has_pii is True
    assert res.entity_counts == {
        "email": 1,
        "phone": 1,
        "ssn": 1,
        "credit_card": 1,
        "iban": 1,
        "pan": 1,
        "ip_address": 1,
        "api_key": 1,
        "street_address": 1,
    }
    assert "alice.smith@acme.com" not in res.sanitized_text
    assert "4111-1111-1111-1111" not in res.sanitized_text
    assert "123-45-6789" not in res.sanitized_text
    assert "gsk_1234567890abcdef1234" not in res.sanitized_text
    assert "[REDACTED_EMAIL]" in res.sanitized_text
    assert "[REDACTED_CREDIT_CARD]" in res.sanitized_text
    assert "[REDACTED_API_KEY]" in res.sanitized_text

    # Idempotency: scanning already-redacted text must not re-trigger.
    res2 = scan_pii(res.sanitized_text, settings=_cfg())
    assert res2.has_pii is False

    # False-positive checks: dates, pricing, versions, loopback, Luhn-invalid digits.
    clean_text = (
        "Pro Plan: $49/mo updated 2026-12-16 at https://acme.example/pricing "
        "release v1.2.3.4 local http://127.0.0.1:8000 order 4111111111111112"
    )
    clean_res = scan_pii(clean_text, settings=_cfg())
    assert clean_res.has_pii is False


def test_pii_guard_modes_redact_warn_block_and_disabled() -> None:
    text = "Reach me at bob@example.org"

    redacted = guard_text(text, settings=_cfg(pii_guardrails_mode="redact"))
    assert redacted.action == "redacted"
    assert redacted.sanitized_text == "Reach me at [REDACTED_EMAIL]"

    warned = guard_text(text, settings=_cfg(pii_guardrails_mode="warn"))
    assert warned.action == "warned"
    assert warned.sanitized_text == text
    assert warned.has_pii is True

    disabled = guard_text(text, settings=_cfg(pii_guardrails_enabled=False))
    assert disabled.action == "none"
    assert disabled.has_pii is False
    assert disabled.sanitized_text == text

    try:
        guard_text(text, settings=_cfg(pii_guardrails_mode="block"), allow_block=True)
        raise AssertionError("Expected PIIDetectedError in block mode")
    except PIIDetectedError as exc:
        assert exc.result.entity_counts == {"email": 1}

    # Background paths with allow_block=False fall back to redaction.
    bg = guard_text(text, settings=_cfg(pii_guardrails_mode="block"), allow_block=False)
    assert bg.action == "redacted"
    assert "[REDACTED_EMAIL]" in bg.sanitized_text


def test_guardrails_status_and_scan_endpoints(client: TestClient) -> None:
    headers = register_user(client, "guard-api@example.com")

    status_res = client.get("/api/guardrails/status", headers=headers)
    assert status_res.status_code == 200
    status_body = status_res.json()
    assert status_body["enabled"] is True
    assert status_body["mode"] == "redact"
    assert any(e["id"] == "email" and e["enabled"] for e in status_body["supported_entities"])

    scan_res = client.post(
        "/api/guardrails/scan",
        json={"text": "Call +1 (415) 555-2671 or mail founder@startup.io"},
        headers=headers,
    )
    assert scan_res.status_code == 200
    scan_body = scan_res.json()
    assert scan_body["has_pii"] is True
    assert scan_body["entity_counts"] == {"email": 1, "phone": 1}
    assert "founder@startup.io" not in scan_body["sanitized_text"]
    # Raw PII must never appear in previews.
    for finding in scan_body["findings"]:
        assert "founder@startup.io" not in finding["preview"]
        assert "555-2671" not in finding["preview"]

    int_res = client.get("/api/integrations/status", headers=headers)
    assert int_res.status_code == 200
    assert any(i["id"] == "pii_guard" and i["enabled"] for i in int_res.json())


def test_assistant_and_memory_guardrails_redact_and_block(
    client: TestClient, db_session: Session, monkeypatch
) -> None:
    seen_prompts = []

    async def fake_llm(*, system_prompt, user_prompt, settings, json_mode=False):
        seen_prompts.append(user_prompt)
        if json_mode:
            return json.dumps({"memories": [], "intent": "chat", "suggestions": []})
        return "Sure, I removed private details."

    monkeypatch.setattr("app.services.assistant._run_llm", fake_llm)
    headers = register_user(client, "guard-chat@example.com")

    res = client.post(
        "/api/assistant/message",
        json={"content": "Contact me at ceo@secretcorp.com or 415-555-0199"},
        headers=headers,
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["pii_guardrail"]["detected"] is True
    assert body["pii_guardrail"]["action"] == "redacted"
    assert "ceo@secretcorp.com" not in body["user_message"]["content"]
    assert "[REDACTED_EMAIL]" in body["user_message"]["content"]
    assert all("ceo@secretcorp.com" not in p for p in seen_prompts)

    stored_msgs = db_session.query(ConversationMessage).all()
    assert all("ceo@secretcorp.com" not in m.content for m in stored_msgs)

    mem_res = client.post(
        "/api/knowledge/memories",
        json={"content": "Customer email is buyer@acme.io", "kind": "customer"},
        headers=headers,
    )
    assert mem_res.status_code == 201
    assert mem_res.json()["content"] == "Customer email is [REDACTED_EMAIL]"
    assert mem_res.json()["pii_guardrail"]["entity_counts"] == {"email": 1}

    # Block mode rejects PII with HTTP 422.
    monkeypatch.setenv("PII_GUARDRAILS_MODE", "block")
    from app.core.config import get_settings

    get_settings.cache_clear()
    try:
        blocked = client.post(
            "/api/assistant/message",
            json={"content": "My SSN is 123-45-6789"},
            headers=headers,
        )
        assert blocked.status_code == 422
        assert blocked.json()["pii_guardrail"]["action"] == "blocked"
    finally:
        monkeypatch.delenv("PII_GUARDRAILS_MODE", raising=False)
        get_settings.cache_clear()


def test_meeting_agent_and_outbound_clients_scrub_pii(
    client: TestClient, db_session: Session, monkeypatch
) -> None:
    captured = []

    async def fake_agent_llm(*, system_prompt, user_prompt, settings, json_mode=False):
        captured.append(user_prompt)
        if json_mode:
            return json.dumps({
                "title": "Demo Call",
                "summary": "Discussed onboarding.",
                "decisions": [],
                "action_items": [],
                "customer_pain_points": [],
                "proposed_memories": [{"kind": "customer", "content": "Email priya@studio.in for follow-up."}],
            })
        return "Summary referencing [REDACTED_EMAIL]."

    monkeypatch.setattr("app.api.routes.integrations._run_llm", fake_agent_llm)
    monkeypatch.setattr("app.api.routes.agent._run_llm", fake_agent_llm)
    headers = register_user(client, "guard-pipes@example.com")

    meet = client.post(
        "/api/meetings/summarize",
        json={"text": "Priya said reach out to priya@studio.in or 415-555-8822 anytime.", "title": "Priya"},
        headers=headers,
    )
    assert meet.status_code == 200
    assert meet.json()["pii_guardrail"]["detected"] is True
    assert "priya@studio.in" not in meet.json()["proposed_memories"][0]["content"]
    assert all("priya@studio.in" not in p for p in captured)

    agent = client.post(
        "/api/agent/run",
        json={"activity": "ideation", "inputs": {"problem": "Leads email test@leak.io", "audience": "Founders"}},
        headers=headers,
    )
    assert agent.status_code == 200
    assert agent.json()["pii_guardrail"]["entity_counts"] == {"email": 1}
    assert all("test@leak.io" not in p for p in captured)

    # Tavily, Embeddings, and Langfuse never emit raw PII.
    outbound_queries = []

    def handler(request: httpx.Request) -> httpx.Response:
        outbound_queries.append(json.loads(request.content.decode("utf-8")))
        if "tavily" in str(request.url):
            return httpx.Response(200, json={"results": []})
        return httpx.Response(200, json={"embedding": {"values": [1.0] * 16}})

    async def run_outbound():
        cfg = _cfg(tavily_api_key="tvly-test", gemini_api_key="gem-test", embedding_dimensions=8)
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as hc:
            await tavily_search("pricing for user@leak.com", settings=cfg, http_client=hc)
            await embed_text("remember user@leak.com", settings=cfg, http_client=hc)

    asyncio.run(run_outbound())
    assert "user@leak.com" not in outbound_queries[0]["query"]
    assert "[REDACTED_EMAIL]" in outbound_queries[0]["query"]
    assert "user@leak.com" not in outbound_queries[1]["content"]["parts"][0]["text"]

    batch = langfuse.build_batch(
        name="reply",
        model="m",
        system_prompt="sys",
        user_prompt="secret gsk_1234567890abcdef1234",
        output="reply to alice@example.com",
        started=langfuse.now(),
        ended=langfuse.now(),
    )
    gen = batch["batch"][1]["body"]
    assert "gsk_1234567890abcdef1234" not in gen["input"][1]["content"]
    assert "alice@example.com" not in gen["output"]


def test_analyze_change_redacts_pii_and_preserves_verification(db_session: Session) -> None:
    user = User(email="guard-diff@example.com", hashed_password="x", full_name="Guard")
    db_session.add(user)
    db_session.flush()
    comp = Competitor(user_id=user.id, name="RivalCo", domain="rival.example")
    db_session.add(comp)
    db_session.flush()
    page = TrackedPage(user_id=user.id, competitor_id=comp.id, url="https://rival.example/contact", page_type="pricing")
    db_session.add(page)
    db_session.flush()

    old_text = "Contact sales@rival.example"
    new_text = "Contact enterprise@rival.example for custom pricing"
    snap1 = Snapshot(user_id=user.id, tracked_page_id=page.id, content_text=old_text, content_hash=hash_text(old_text), http_status=200)
    snap2 = Snapshot(user_id=user.id, tracked_page_id=page.id, content_text=new_text, content_hash=hash_text(new_text), http_status=200)
    db_session.add_all([snap1, snap2])
    db_session.flush()
    change = Change(
        user_id=user.id,
        tracked_page_id=page.id,
        previous_snapshot_id=snap1.id,
        current_snapshot_id=snap2.id,
        diff_text=f"- {old_text}\n+ {new_text}",
        added_text=new_text,
        removed_text=old_text,
        status="pending",
    )
    db_session.add(change)
    db_session.commit()

    sent_prompts = []

    def handler(request: httpx.Request) -> httpx.Response:
        sent_prompts.append(json.loads(request.content.decode("utf-8")))
        return httpx.Response(
            200,
            json={
                "message": {
                    "content": json.dumps({
                        "summary": "Enterprise contact updated for custom pricing.",
                        "category": "pricing",
                        "importance": "medium",
                        "evidence_quote": "Contact [REDACTED_EMAIL] for custom pricing",
                    })
                }
            },
        )

    async def go() -> Insight:
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as hc:
            return await analyze_change(db_session, change, settings=_cfg(), http_client=hc)

    insight = asyncio.run(go())
    assert "enterprise@rival.example" not in sent_prompts[0]["messages"][1]["content"]
    assert insight.analysis_status == "analyzed"
    assert insight.is_verified is True
