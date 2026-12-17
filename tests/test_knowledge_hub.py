"""Knowledge Hub: conversations, learning, adaptation, retrieval and ownership."""

import asyncio
import json
from datetime import datetime, timedelta, timezone

import httpx
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.models.knowledge import Memory
from app.services.embeddings import embed_text, resolve_provider
from app.services.knowledge import rank_memories
from tests.conftest import register_user


def _fake_llm(learn_payloads, replies):
    calls = {"reply_prompts": [], "learn_prompts": []}

    async def fake_run_llm(*, system_prompt, user_prompt, settings, json_mode=False):
        if json_mode:
            calls["learn_prompts"].append(user_prompt)
            return json.dumps(learn_payloads.pop(0)) if learn_payloads else "{}"
        calls["reply_prompts"].append(user_prompt)
        return replies.pop(0) if replies else "OK."

    return fake_run_llm, calls


def test_conversation_learns_adapts_and_recalls(client: TestClient, monkeypatch) -> None:
    async def no_web(*a, **k):
        return []

    learn = [
        {
            "memories": [{"kind": "customer", "content": "The founder's startup targets freelancers in India."}],
            "profile_updates": {"targetLocation": "India", "industry": "Fintech", "bogus": "x"},
            "competitors": ["FreshBooks"],
            "intent": "market",
            "suggestions": ["Compare FreshBooks pricing"],
            "title": "Invoicing app market",
        },
        {
            "memories": [
                {"kind": "customer", "content": "The founder's startup targets freelancers in Southeast Asia."}
            ],
            "profile_updates": {},
            "intent": "chat",
            "suggestions": [],
        },
    ]
    replies = ["## Market\n" + "Detailed brief. " * 60, "Noted, Southeast Asia it is."]
    fake, calls = _fake_llm(learn, replies)
    monkeypatch.setattr("app.services.assistant._run_llm", fake)
    monkeypatch.setattr("app.services.assistant.tavily_search", no_web)

    headers = register_user(client, "hub@example.com")
    first = client.post(
        "/api/assistant/message",
        json={"content": "I'm building an invoicing app for freelancers in India", "profile": {"industry": "Fintech"}},
        headers=headers,
    )
    assert first.status_code == 200, first.text
    body = first.json()
    conv_id = body["conversation"]["id"]
    assert body["conversation"]["created"] is True
    assert body["conversation"]["title"] == "Invoicing app market"
    assert body["intent"] == "market"
    assert body["deliverable"] is True
    assert body["profile_updates"] == {"targetLocation": "India", "industry": "Fintech"}
    assert body["competitors"] == ["FreshBooks"]
    assert len(body["learned"]) == 1
    memory_id = body["learned"][0]["id"]
    assert "industry: Fintech" in calls["reply_prompts"][0]

    # Second message: the newer statement replaces the older one (adaptation).
    second = client.post(
        "/api/assistant/message",
        json={"content": "Actually we are focusing on Southeast Asia now", "conversation_id": conv_id},
        headers=headers,
    )
    assert second.status_code == 200, second.text
    assert second.json()["learned"][0]["id"] == memory_id
    assert "invoicing app for freelancers in India" in calls["reply_prompts"][1]  # history passed
    assert "freelancers in India" in calls["reply_prompts"][1]  # memory recalled

    mems = client.get("/api/knowledge/memories", headers=headers).json()
    assert len(mems) == 1
    assert mems[0]["content"].endswith("Southeast Asia.")

    convs = client.get("/api/conversations", headers=headers).json()
    assert convs[0]["id"] == conv_id and convs[0]["message_count"] == 4
    found = client.get("/api/conversations", params={"q": "Southeast"}, headers=headers).json()
    assert [c["id"] for c in found] == [conv_id]

    thread = client.get(f"/api/conversations/{conv_id}", headers=headers).json()
    assert [m["role"] for m in thread["messages"]] == ["user", "assistant", "user", "assistant"]
    assert thread["messages"][1]["meta"]["learned"][0]["kind"] == "customer"

    summary = client.get("/api/knowledge/summary", headers=headers).json()
    assert summary == {
        "conversations": 1,
        "messages": 4,
        "memories": 1,
        "by_kind": {"customer": 1},
        "embedding_provider": "none",
    }


def test_learning_can_be_paused(client: TestClient, monkeypatch) -> None:
    fake, _ = _fake_llm(
        [{"memories": [{"kind": "goal", "content": "The founder wants 100 customers by June."}]}], ["Sure."]
    )
    monkeypatch.setattr("app.services.assistant._run_llm", fake)
    headers = register_user(client, "pause@example.com")
    res = client.post(
        "/api/assistant/message", json={"content": "We want 100 customers by June", "learn": False}, headers=headers
    )
    assert res.status_code == 200
    assert res.json()["learned"] == []
    assert client.get("/api/knowledge/memories", headers=headers).json() == []


def test_ai_unavailable_saves_nothing(client: TestClient, monkeypatch) -> None:
    async def down(**kwargs):
        return None

    monkeypatch.setattr("app.services.assistant._run_llm", down)
    headers = register_user(client, "down@example.com")
    res = client.post("/api/assistant/message", json={"content": "hello there"}, headers=headers)
    assert res.status_code == 503
    assert client.get("/api/conversations", headers=headers).json() == []


def test_memory_crud_and_ownership(client: TestClient) -> None:
    owner = register_user(client, "owner-mem@example.com")
    other = register_user(client, "other-mem@example.com")

    created = client.post(
        "/api/knowledge/memories", json={"content": "We never offer discounts.", "kind": "preference"}, headers=owner
    )
    assert created.status_code == 201
    mem_id = created.json()["id"]
    assert created.json()["source"] == "manual"

    assert client.post(
        "/api/knowledge/memories", json={"content": "Bad kind here", "kind": "nope"}, headers=owner
    ).status_code == 422

    patched = client.patch(
        f"/api/knowledge/memories/{mem_id}", json={"pinned": True, "content": "We rarely offer discounts."}, headers=owner
    )
    assert patched.status_code == 200
    assert patched.json()["pinned"] is True and patched.json()["source"] == "edited"

    assert client.patch(f"/api/knowledge/memories/{mem_id}", json={"pinned": False}, headers=other).status_code == 404
    assert client.delete(f"/api/knowledge/memories/{mem_id}", headers=other).status_code == 404
    assert client.get("/api/conversations/999999", headers=other).status_code == 404

    assert client.delete(f"/api/knowledge/memories/{mem_id}", headers=owner).status_code == 204
    assert client.get("/api/knowledge/memories", headers=owner).json() == []


def test_rank_memories_prefers_relevant_recent_and_pinned() -> None:
    now = datetime.now(timezone.utc)
    fresh = Memory(id=1, kind="competitor", content="FreshBooks is a competitor", pinned=False, use_count=0,
                   created_at=now, updated_at=now)
    stale = Memory(id=2, kind="competitor", content="Zoho Invoice is a competitor", pinned=False, use_count=0,
                   created_at=now - timedelta(days=120), updated_at=now - timedelta(days=120))
    pinned = Memory(id=3, kind="preference", content="Always answer in short bullet points", pinned=True,
                    use_count=0, created_at=now, updated_at=now)
    unrelated = Memory(id=4, kind="fact", content="Office is in Chennai", pinned=False, use_count=0,
                       created_at=now, updated_at=now)
    ranked = rank_memories([stale, fresh, pinned, unrelated], "who are my competitors?", None, now=now)
    ids = [r.memory.id for r in ranked]
    assert ids[0] == 3 or ids.index(1) < ids.index(2)
    assert ids.index(1) < ids.index(2)
    assert 3 in ids and 4 not in ids


def test_gemini_embeddings_are_normalised() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.headers["x-goog-api-key"] == "g-test"
        assert "gemini-embedding-001:embedContent" in str(request.url)
        return httpx.Response(200, json={"embedding": {"values": [3.0, 4.0] + [0.0] * 3000}})

    cfg = Settings(
        database_url="mysql+pymysql://u:p@localhost:3306/signaldesk_test",
        gemini_api_key="g-test",
        embedding_dimensions=768,
    )
    assert resolve_provider(cfg) == "gemini"

    async def go():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as hc:
            return await embed_text("hello", settings=cfg, http_client=hc)

    vec = asyncio.run(go())
    assert len(vec) == 768
    assert abs(vec[0] - 0.6) < 1e-6 and abs(vec[1] - 0.8) < 1e-6
    no_key = Settings(database_url="mysql+pymysql://u:p@localhost:3306/signaldesk_test")
    assert resolve_provider(no_key) == "none"
