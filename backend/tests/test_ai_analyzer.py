import asyncio
import json
from typing import Any, Dict, List

from fastapi.testclient import TestClient
import httpx
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.models.change import Change
from app.models.competitor import Competitor
from app.models.review import Review
from app.models.snapshot import Snapshot
from app.models.tracked_page import TrackedPage
from app.models.user import User
from app.services.ai_analyzer import analyze_change
from app.services.circuit_breaker import CircuitBreaker
from app.services.extractor import hash_text
from tests.conftest import register_user


def _seed_change(
    db: Session,
    *,
    old_text: str = "Header boilerplate\nPro Plan: $29/mo\nUnchanged footer info",
    new_text: str = "Header boilerplate\nPro Plan: $49/mo\nUnchanged footer info",
    removed_text: str = "Pro Plan: $29/mo",
    added_text: str = "Pro Plan: $49/mo",
) -> Change:
    user = db.query(User).filter(User.email == "ai@example.com").first()
    if user is None:
        user = User(email="ai@example.com", hashed_password="x", full_name="AI Founder")
        db.add(user)
        db.flush()

    comp = Competitor(user_id=user.id, name="RivalAI", domain="rivalai.example")
    db.add(comp)
    db.flush()

    page = TrackedPage(
        user_id=user.id,
        competitor_id=comp.id,
        url="https://rivalai.example/pricing",
        page_type="pricing",
    )
    db.add(page)
    db.flush()

    snap1 = Snapshot(
        user_id=user.id,
        tracked_page_id=page.id,
        content_text=old_text,
        content_hash=hash_text(old_text),
        http_status=200,
    )
    snap2 = Snapshot(
        user_id=user.id,
        tracked_page_id=page.id,
        content_text=new_text,
        content_hash=hash_text(new_text),
        http_status=200,
    )
    db.add_all([snap1, snap2])
    db.flush()

    change = Change(
        user_id=user.id,
        tracked_page_id=page.id,
        previous_snapshot_id=snap1.id,
        current_snapshot_id=snap2.id,
        diff_text=f"- {removed_text}\n+ {added_text}",
        added_text=added_text,
        removed_text=removed_text,
        status="pending",
    )
    db.add(change)
    db.commit()
    db.refresh(change)
    return change


def _ai_settings() -> Settings:
    return Settings(
        ollama_base_url="http://ollama-primary.local:11434",
        ollama_secondary_url="http://ollama-secondary.local:11434",
        ollama_primary_model="qwen3:4b",
        ollama_secondary_model="qwen2.5:3b",
        ollama_json_max_retries=2,
        ollama_max_concurrency=2,
        ollama_cb_failure_threshold=3,
    )


def test_price_change_produces_verified_insight_and_sends_only_diff(
    db_session: Session,
) -> None:
    change = _seed_change(db_session)
    captured_prompts: List[Dict[str, Any]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        captured_prompts.append(body)
        return httpx.Response(
            200,
            json={
                "message": {
                    "content": json.dumps(
                        {
                            "summary": "Pro Plan price increased from $29/mo to $49/mo.",
                            "category": "pricing",
                            "importance": "high",
                            "evidence_quote": "Pro Plan: $49/mo",
                        }
                    )
                }
            },
        )

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            return await analyze_change(
                db_session,
                change,
                settings=_ai_settings(),
                http_client=client,
                circuit_breaker=CircuitBreaker(),
            )

    insight = asyncio.run(run())
    assert insight.analysis_status == "analyzed"
    assert insight.is_verified is True
    assert insight.category == "pricing"
    assert insight.importance == "high"
    assert insight.evidence_quote == "Pro Plan: $49/mo"
    assert insight.model_used == "qwen3:4b"

    # Verify only changed text (not unrelated boilerplate) was sent
    sent_user_msg = captured_prompts[0]["messages"][1]["content"]
    assert "Pro Plan: $49/mo" in sent_user_msg
    assert "Header boilerplate" not in sent_user_msg
    assert "Unchanged footer info" not in sent_user_msg
    assert "<untrusted_scraped_diff>" in sent_user_msg

    # Verify pending review created with original AI text
    review = db_session.query(Review).filter(Review.insight_id == insight.id).one()
    assert review.decision == "pending"
    assert review.original_ai_text == insight.summary


def test_fake_quote_is_marked_unverified(db_session: Session) -> None:
    change = _seed_change(db_session)

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "message": {
                    "content": json.dumps(
                        {
                            "summary": "Added a 90% annual discount.",
                            "category": "pricing",
                            "importance": "medium",
                            "evidence_quote": "90% annual discount for everyone",
                        }
                    )
                }
            },
        )

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            return await analyze_change(
                db_session,
                change,
                settings=_ai_settings(),
                http_client=client,
                circuit_breaker=CircuitBreaker(),
            )

    insight = asyncio.run(run())
    assert insight.analysis_status == "analyzed"
    assert insight.is_verified is False


def test_primary_fails_falls_back_to_secondary_and_no_ai_still_shows_diff(
    client: TestClient,
    db_session: Session,
    monkeypatch,
) -> None:
    headers = register_user(client, "fallback@example.com")
    comp = client.post(
        "/api/competitors", json={"name": "FallbackCo"}, headers=headers
    ).json()
    page = client.post(
        f"/api/competitors/{comp['id']}/pages",
        json={"url": "https://fallbackco.example/pricing"},
        headers=headers,
    ).json()

    user = db_session.query(User).filter(User.email == "fallback@example.com").one()
    s1 = Snapshot(
        user_id=user.id,
        tracked_page_id=page["id"],
        content_text="Basic $10",
        content_hash=hash_text("Basic $10"),
    )
    s2 = Snapshot(
        user_id=user.id,
        tracked_page_id=page["id"],
        content_text="Basic $20",
        content_hash=hash_text("Basic $20"),
    )
    db_session.add_all([s1, s2])
    db_session.flush()
    change = Change(
        user_id=user.id,
        tracked_page_id=page["id"],
        previous_snapshot_id=s1.id,
        current_snapshot_id=s2.id,
        diff_text="- Basic $10\n+ Basic $20",
        removed_text="Basic $10",
        added_text="Basic $20",
    )
    db_session.add(change)
    db_session.commit()
    db_session.refresh(change)

    # 1. Primary fails (503), secondary succeeds
    def primary_down_secondary_ok(request: httpx.Request) -> httpx.Response:
        if "ollama-primary" in str(request.url):
            return httpx.Response(503, text="primary down")
        return httpx.Response(
            200,
            json={
                "message": {
                    "content": json.dumps(
                        {
                            "summary": "Basic tier doubled from $10 to $20.",
                            "category": "pricing",
                            "importance": "high",
                            "evidence_quote": "Basic $20",
                        }
                    )
                }
            },
        )

    async def run_secondary():
        async with httpx.AsyncClient(
            transport=httpx.MockTransport(primary_down_secondary_ok)
        ) as hc:
            return await analyze_change(
                db_session,
                change,
                settings=_ai_settings(),
                http_client=hc,
                circuit_breaker=CircuitBreaker(),
            )

    sec_insight = asyncio.run(run_secondary())
    assert sec_insight.model_used == "qwen2.5:3b"
    assert sec_insight.is_verified is True

    # 2. Both Ollama instances stopped -> no_ai mode, raw diff still shown via API
    def all_down(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("Connection refused", request=request)

    async def run_no_ai():
        async with httpx.AsyncClient(transport=httpx.MockTransport(all_down)) as hc:
            return await analyze_change(
                db_session,
                change,
                settings=_ai_settings(),
                http_client=hc,
                circuit_breaker=CircuitBreaker(),
            )

    no_ai_insight = asyncio.run(run_no_ai())
    assert no_ai_insight.analysis_status == "no_ai"
    assert no_ai_insight.summary == "AI summary unavailable"
    assert no_ai_insight.model_used is None

    res = client.get("/api/insights", headers=headers)
    assert res.status_code == 200
    items = res.json()
    assert len(items) == 1
    assert items[0]["analysis_status"] == "no_ai"
    assert items[0]["summary"] == "AI summary unavailable"
    assert items[0]["removed_text"] == "Basic $10"
    assert items[0]["added_text"] == "Basic $20"
    assert "- Basic $10" in items[0]["diff_text"]


def test_invalid_ai_json_retries_twice_then_saves_unanalyzed(
    db_session: Session,
) -> None:
    change = _seed_change(db_session)
    calls = {"count": 0}

    def always_bad_json(request: httpx.Request) -> httpx.Response:
        calls["count"] += 1
        return httpx.Response(200, json={"message": {"content": "not valid json at all"}})

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(always_bad_json)) as hc:
            return await analyze_change(
                db_session,
                change,
                settings=_ai_settings(),
                http_client=hc,
                circuit_breaker=CircuitBreaker(),
            )

    insight = asyncio.run(run())
    # 1 initial + 2 stricter-prompt retries = 3 calls
    assert calls["count"] == 3
    assert insight.analysis_status == "unanalyzed"
    assert insight.is_verified is False


def test_concurrency_limit_caps_parallel_ollama_calls(db_session: Session) -> None:
    changes = [_seed_change(db_session) for _ in range(4)]
    concurrency = {"active": 0, "max_seen": 0}

    async def slow_handler(request: httpx.Request) -> httpx.Response:
        concurrency["active"] += 1
        concurrency["max_seen"] = max(concurrency["max_seen"], concurrency["active"])
        await asyncio.sleep(0.03)
        concurrency["active"] -= 1
        return httpx.Response(
            200,
            json={
                "message": {
                    "content": json.dumps(
                        {
                            "summary": "Pro price changed.",
                            "category": "pricing",
                            "importance": "high",
                            "evidence_quote": "Pro Plan: $49/mo",
                        }
                    )
                }
            },
        )

    settings = Settings(
        ollama_base_url="http://ollama-primary.local:11434",
        ollama_primary_model="qwen3:4b",
        ollama_max_concurrency=2,
    )
    breaker = CircuitBreaker()

    async def run_all():
        async with httpx.AsyncClient(transport=httpx.MockTransport(slow_handler)) as hc:
            await asyncio.gather(
                *[
                    analyze_change(
                        db_session,
                        chg,
                        settings=settings,
                        http_client=hc,
                        circuit_breaker=breaker,
                    )
                    for chg in changes
                ]
            )

    asyncio.run(run_all())
    assert concurrency["max_seen"] <= 2


def test_insights_endpoints_enforce_user_isolation(
    client: TestClient,
    db_session: Session,
    monkeypatch,
) -> None:
    user_a = register_user(client, "ia@example.com")
    user_b = register_user(client, "ib@example.com")

    comp = client.post("/api/competitors", json={"name": "IsoCo"}, headers=user_a).json()
    page = client.post(
        f"/api/competitors/{comp['id']}/pages",
        json={"url": "https://isoco.example/pricing"},
        headers=user_a,
    ).json()

    owner = db_session.query(User).filter(User.email == "ia@example.com").one()
    snap = Snapshot(
        user_id=owner.id,
        tracked_page_id=page["id"],
        content_text="Pro $99",
        content_hash=hash_text("Pro $99"),
    )
    db_session.add(snap)
    db_session.flush()
    change = Change(
        user_id=owner.id,
        tracked_page_id=page["id"],
        current_snapshot_id=snap.id,
        diff_text="+ Pro $99",
        added_text="Pro $99",
    )
    db_session.add(change)
    db_session.commit()
    db_session.refresh(change)

    async def fake_analyze(db, chg):
        from app.services.ai_analyzer import _upsert_insight_and_review

        return _upsert_insight_and_review(
            db,
            change=chg,
            summary="New Pro tier at $99.",
            category="pricing",
            importance="high",
            evidence_quote="Pro $99",
            is_verified=True,
            analysis_status="analyzed",
            model_used="qwen3:4b",
            original_ai_payload={},
        )

    monkeypatch.setattr("app.api.routes.insights.analyze_change", fake_analyze)

    res = client.post(f"/api/changes/{change.id}/analyze", headers=user_a)
    assert res.status_code == 200
    insight_id = res.json()["id"]

    assert len(client.get("/api/insights", headers=user_a).json()) == 1
    assert client.get("/api/insights", headers=user_b).json() == []
    assert client.get(f"/api/insights/{insight_id}", headers=user_b).status_code == 404
    assert client.post(f"/api/changes/{change.id}/analyze", headers=user_b).status_code == 404


def test_ollama_api_key_sends_bearer_authorization_header(
    client: TestClient,
    db_session: Session,
) -> None:
    headers = register_user(client, "ollamakey@example.com")
    comp = client.post("/api/competitors", json={"name": "AuthAI"}, headers=headers).json()
    page = client.post(
        f"/api/competitors/{comp['id']}/pages",
        json={"url": "https://authai.example/pricing"},
        headers=headers,
    ).json()

    owner = db_session.query(User).filter(User.email == "ollamakey@example.com").one()
    snap = Snapshot(
        user_id=owner.id,
        tracked_page_id=page["id"],
        content_text="Pro $79/mo",
        content_hash=hash_text("Pro $79/mo"),
    )
    db_session.add(snap)
    db_session.flush()
    change = Change(
        user_id=owner.id,
        tracked_page_id=page["id"],
        current_snapshot_id=snap.id,
        diff_text="+ Pro $79/mo",
        added_text="Pro $79/mo",
    )
    db_session.add(change)
    db_session.commit()
    db_session.refresh(change)

    seen_auth: list[str] = []
    seen_think: list[object] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen_auth.append(request.headers.get("authorization", ""))
        seen_think.append(json.loads(request.content).get("think"))
        return httpx.Response(
            200,
            json={
                "message": {
                    "content": json.dumps(
                        {
                            "summary": "Pro tier set to $79/mo.",
                            "category": "pricing",
                            "importance": "high",
                            "evidence_quote": "Pro $79/mo",
                        }
                    )
                }
            },
        )

    cfg = _ai_settings()
    cfg.ollama_api_key = "test-ollama-secret"

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as hc:
            return await analyze_change(
                db_session,
                change,
                settings=cfg,
                http_client=hc,
                circuit_breaker=CircuitBreaker(),
            )

    insight = asyncio.run(run())
    assert insight.analysis_status == "analyzed"
    assert seen_auth == ["Bearer test-ollama-secret"]
    assert seen_think == [False]
