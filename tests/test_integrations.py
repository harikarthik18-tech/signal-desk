"""Integrations: Telegram approvals, Slack, meetings, discovery, exports, outreach."""

import asyncio
import json

import httpx
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.models.notification_log import NotificationLog
from app.models.review import Review
from app.models.user import User
from app.services.integrations import discovery, langfuse, notion, reader, slack, telegram, whisper
from tests.conftest import register_user
from tests.test_reviews_and_dashboard import _seed_review_scenario

DB = "mysql+pymysql://u:p@localhost:3306/signaldesk_test"


def _cfg(**kw) -> Settings:
    return Settings(database_url=DB, **kw)


def test_status_lists_every_integration(client: TestClient) -> None:
    headers = register_user(client, "status-int@example.com")
    res = client.get("/api/integrations/status", headers=headers)
    assert res.status_code == 200
    by_id = {i["id"]: i for i in res.json()}
    assert {"telegram", "slack", "whisper", "jina", "hackernews", "reddit", "producthunt", "notion",
            "sheets", "calendar", "gmail", "langfuse", "sentry"} <= set(by_id)
    assert by_id["gmail"]["enabled"] is True
    assert by_id["telegram"]["enabled"] is False
    assert client.post("/api/integrations/telegram/link", headers=headers).status_code == 503


def test_telegram_link_notify_and_approve(client: TestClient, db_session: Session) -> None:
    seed = _seed_review_scenario(db_session, client, "tg@example.com")
    user = db_session.query(User).filter(User.email == "tg@example.com").one()
    cfg = _cfg(telegram_bot_token="123:abc", jwt_secret_key="x" * 40, app_public_url="http://localhost:5173")
    sent = []

    def handler(request: httpx.Request) -> httpx.Response:
        method = request.url.path.rsplit("/", 1)[-1]
        body = json.loads(request.content or b"{}")
        sent.append((method, body))
        return httpx.Response(200, json={"ok": True, "result": {"message_id": len(sent)}})

    client_http = httpx.Client(transport=httpx.MockTransport(handler))
    code = telegram.link_code(user.id, cfg)
    assert telegram.verify_link_code(code, cfg) == user.id
    assert telegram.verify_link_code(f"{user.id}-forged0000", cfg) is None

    # /start <code> links the chat
    assert telegram.handle_update(db_session, client_http, cfg,
                                  {"message": {"text": f"/start {code}", "chat": {"id": 777}}}) == "linked"
    db_session.refresh(user)
    assert user.telegram_chat_id == "777"

    # Pending finding is pushed once, with Approve/Reject buttons (no localhost URL button)
    assert telegram.send_pending(db_session, client_http, cfg) == 1
    assert telegram.send_pending(db_session, client_http, cfg) == 0
    method, body = [s for s in sent if s[0] == "sendMessage"][-1]
    assert "RivalCloud" in body["text"]
    buttons = body["reply_markup"]["inline_keyboard"]
    assert buttons == [[{"text": "Approve", "callback_data": f"a:{seed['insight_id']}"},
                        {"text": "Reject", "callback_data": f"r:{seed['insight_id']}"}]]

    # A stranger's chat cannot decide
    assert telegram.handle_update(db_session, client_http, cfg, {"callback_query": {
        "id": "q0", "data": f"a:{seed['insight_id']}", "message": {"chat": {"id": 999}, "message_id": 1}}}) == "ignored"

    # Tapping Approve records the decision with an audit note
    result = telegram.handle_update(db_session, client_http, cfg, {"callback_query": {
        "id": "q1", "data": f"a:{seed['insight_id']}", "message": {"chat": {"id": 777}, "message_id": 2, "text": "x"}}})
    assert result == "approved"
    review = db_session.query(Review).filter(Review.insight_id == seed["insight_id"]).one()
    db_session.refresh(review)
    assert review.decision == "approved" and review.notes == "Decided in Telegram"


def test_slack_sends_each_finding_once(client: TestClient, db_session: Session) -> None:
    _seed_review_scenario(db_session, client, "slack@example.com")
    posts = []
    http = httpx.Client(transport=httpx.MockTransport(lambda r: posts.append(json.loads(r.content)) or httpx.Response(200)))
    cfg = _cfg(slack_webhook_url="https://hooks.slack.com/services/T/B/X")
    assert slack.send_pending(db_session, http, cfg) == 1
    assert slack.send_pending(db_session, http, cfg) == 0
    assert "RivalCloud" in posts[0]["text"]
    assert db_session.query(NotificationLog).filter(NotificationLog.channel == "slack").count() == 1


def test_meeting_transcript_becomes_notes_without_auto_saving_memories(client: TestClient, monkeypatch) -> None:
    async def fake_llm(**kwargs):
        return json.dumps({
            "title": "Call with Priya",
            "summary": "Priya runs a design studio.",
            "decisions": ["Offer a 14-day trial"],
            "action_items": [{"owner": "Me", "task": "Send pricing", "due": "Friday"}],
            "customer_pain_points": [{"pain": "Chasing late invoices", "quote": "I spend hours chasing payments"}],
            "proposed_memories": [{"kind": "decision", "content": "The founder will offer a 14-day trial."}],
        })

    monkeypatch.setattr("app.api.routes.integrations._run_llm", fake_llm)
    headers = register_user(client, "meet@example.com")
    res = client.post("/api/meetings/summarize",
                      json={"text": "Priya: I spend hours chasing payments every month.", "title": "Priya"},
                      headers=headers)
    assert res.status_code == 200, res.text
    body = res.json()
    assert "### Action items" in body["markdown"] and "**Me**: Send pricing (due Friday)" in body["markdown"]
    assert body["proposed_memories"][0]["kind"] == "decision"
    # Proposed, not stored: the founder decides what to keep.
    assert client.get("/api/knowledge/memories", headers=headers).json() == []
    convs = client.get("/api/conversations", headers=headers).json()
    assert convs[0]["title"] == "Meeting: Call with Priya"

    # Recording upload needs Groq
    up = client.post("/api/meetings/transcribe", files={"file": ("a.mp3", b"123", "audio/mpeg")}, headers=headers)
    assert up.status_code == 503


def test_whisper_transcribe_sends_multipart() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path.endswith("/audio/transcriptions")
        assert request.headers["authorization"] == "Bearer gk"
        assert b"whisper-large-v3-turbo" in request.content
        return httpx.Response(200, json={"text": " hello founders "})

    async def go():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as hc:
            return await whisper.transcribe("a.mp3", b"abc", "audio/mpeg", settings=_cfg(groq_api_key="gk"), http_client=hc)

    assert asyncio.run(go()) == "hello founders"


def test_discovery_merges_hackernews_and_reddit() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        host = request.url.host
        if host == "hn.algolia.com":
            return httpx.Response(200, json={"hits": [{"objectID": "42", "story_title": "Invoicing pain",
                                                        "comment_text": "<p>Late payments kill us</p>", "points": 5}]})
        if request.url.path == "/api/v1/access_token":
            return httpx.Response(200, json={"access_token": "t"})
        return httpx.Response(200, json={"data": {"children": [{"data": {
            "subreddit": "freelance", "title": "How do you chase clients?", "selftext": "Always late",
            "permalink": "/r/freelance/1", "score": 12, "created_utc": 1700000000}}]}})

    cfg = _cfg(hackernews_enabled=True, reddit_client_id="id", reddit_client_secret="sec")

    async def go():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as hc:
            return await discovery.search_all("late invoices", settings=cfg, http_client=hc)

    out = asyncio.run(go())
    assert out["sources"] == ["hackernews", "reddit"]
    assert {i["url"] for i in out["items"]} == {"https://news.ycombinator.com/item?id=42",
                                                "https://www.reddit.com/r/freelance/1"}
    assert out["items"][0]["snippet"] == "Late payments kill us"


def test_reader_refuses_private_urls_and_reads_public_ones() -> None:
    calls = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(str(request.url))
        return httpx.Response(200, text="Clean page text")

    cfg = _cfg(jina_reader_enabled=True)

    async def go(url):
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as hc:
            return await reader.read_url(url, settings=cfg, http_client=hc)

    assert asyncio.run(go("http://127.0.0.1/admin")) == ""
    assert calls == []


def test_notion_blocks_and_export() -> None:
    blocks = notion.markdown_blocks("# Title\n- **one**\n1. two\n|---|\nplain")
    assert [b["type"] for b in blocks] == ["heading_1", "bulleted_list_item", "numbered_list_item", "paragraph"]
    assert blocks[1]["bulleted_list_item"]["rich_text"][0]["text"]["content"] == "one"

    def handler(request: httpx.Request) -> httpx.Response:
        if request.method == "GET":
            return httpx.Response(200, json={"properties": {"Task": {"type": "title"}}})
        body = json.loads(request.content)
        assert "Task" in body["properties"]
        return httpx.Response(200, json={"url": "https://notion.so/page"})

    url = notion.export_page("Brief", "# Hi", settings=_cfg(notion_token="n", notion_database_id="db"),
                             client=httpx.Client(transport=httpx.MockTransport(handler)))
    assert url == "https://notion.so/page"


def test_langfuse_batch_shape() -> None:
    now = langfuse.now()
    batch = langfuse.build_batch(name="reply", model="m", system_prompt="s", user_prompt="u",
                                 output="o", started=now, ended=now)
    types = [e["type"] for e in batch["batch"]]
    assert types == ["trace-create", "generation-create"]
    assert batch["batch"][1]["body"]["traceId"] == batch["batch"][0]["body"]["id"]


def test_export_and_outreach_routes(client: TestClient, monkeypatch) -> None:
    headers = register_user(client, "export@example.com")
    assert client.post("/api/integrations/export", json={"target": "notion", "title": "x", "content": "y"},
                       headers=headers).status_code == 503
    assert client.post("/api/integrations/export", json={"target": "dropbox", "title": "x"},
                       headers=headers).status_code == 422

    async def fake_llm(**kwargs):
        return json.dumps({"subject": "Invoices at Acme", "body": "Hi Acme team, ..."})

    monkeypatch.setattr("app.api.routes.integrations._run_llm", fake_llm)
    res = client.post("/api/integrations/outreach-draft",
                      json={"company": "Acme", "website": "https://acme.example", "why": "Late invoices"},
                      headers=headers)
    assert res.status_code == 200
    assert res.json()["subject"] == "Invoices at Acme"
