import asyncio
import json
from typing import Any, Dict, List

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
    # Per model: 1 initial + 2 stricter-prompt retries = 3 calls.
    # Invalid JSON on primary now falls through to the secondary model
    # (same retry logic) before saving as unanalyzed: 3 + 3 = 6 calls.
    assert calls["count"] == 6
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


