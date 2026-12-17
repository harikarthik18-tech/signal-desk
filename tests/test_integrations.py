"""Integration clients kept for connectors: discovery, reader, Notion."""

import asyncio
import json

import httpx

from app.core.config import Settings
from app.services.integrations import discovery, notion, reader

DB = "mysql+pymysql://u:p@localhost:3306/signaldesk_test"


def _cfg(**kw) -> Settings:
    return Settings(database_url=DB, **kw)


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


