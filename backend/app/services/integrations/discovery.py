"""Customer discovery: real conversations from Hacker News, Reddit and Product Hunt.

- Hacker News (Algolia API): free, no key.
- Reddit: free "script" app credentials (client id + secret), app-only OAuth.
- Product Hunt: free developer token; lists recent launches in a topic.
Every result keeps its source URL so findings stay verifiable.
"""

import asyncio
import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import httpx

from app.core.config import Settings, get_settings
from app.core.logging import get_logger

logger = get_logger(__name__)
_TAG = re.compile(r"<[^>]+>")


def _clean(text: str, limit: int = 500) -> str:
    return re.sub(r"\s+", " ", _TAG.sub(" ", text or "")).strip()[:limit]


def enabled_sources(settings: Optional[Settings] = None) -> List[str]:
    cfg = settings or get_settings()
    out = []
    if cfg.hackernews_enabled:
        out.append("hackernews")
    if cfg.reddit_client_id.strip() and cfg.reddit_client_secret.strip():
        out.append("reddit")
    if cfg.producthunt_token.strip():
        out.append("producthunt")
    return out


async def search_hackernews(client: httpx.AsyncClient, query: str, limit: int = 8) -> List[Dict[str, Any]]:
    resp = await client.get(
        "https://hn.algolia.com/api/v1/search",
        params={"query": query, "tags": "(story,comment)", "hitsPerPage": limit},
    )
    resp.raise_for_status()
    out = []
    for hit in resp.json().get("hits") or []:
        oid = hit.get("objectID")
        title = hit.get("title") or hit.get("story_title") or "Hacker News discussion"
        out.append({
            "source": "hackernews",
            "title": _clean(title, 200),
            "snippet": _clean(hit.get("comment_text") or hit.get("story_text") or title),
            "url": f"https://news.ycombinator.com/item?id={oid}",
            "score": int(hit.get("points") or 0),
            "date": hit.get("created_at"),
        })
    return out


async def search_reddit(client: httpx.AsyncClient, cfg: Settings, query: str, limit: int = 8) -> List[Dict[str, Any]]:
    headers = {"User-Agent": cfg.reddit_user_agent}
    tok = await client.post(
        "https://www.reddit.com/api/v1/access_token",
        data={"grant_type": "client_credentials"},
        auth=(cfg.reddit_client_id.strip(), cfg.reddit_client_secret.strip()),
        headers=headers,
    )
    tok.raise_for_status()
    token = tok.json().get("access_token")
    resp = await client.get(
        "https://oauth.reddit.com/search",
        params={"q": query, "limit": limit, "sort": "relevance", "t": "year", "type": "link"},
        headers={**headers, "Authorization": f"Bearer {token}"},
    )
    resp.raise_for_status()
    out = []
    for child in (resp.json().get("data") or {}).get("children") or []:
        d = child.get("data") or {}
        created = d.get("created_utc")
        out.append({
            "source": "reddit",
            "title": _clean(f"r/{d.get('subreddit')}: {d.get('title')}", 200),
            "snippet": _clean(d.get("selftext") or d.get("title") or ""),
            "url": f"https://www.reddit.com{d.get('permalink', '')}",
            "score": int(d.get("score") or 0),
            "date": datetime.fromtimestamp(created, tz=timezone.utc).isoformat() if created else None,
        })
    return out


_PH_QUERY = """query($topic: String!, $first: Int!) {
  posts(topic: $topic, first: $first, order: NEWEST) {
    edges { node { name tagline url votesCount createdAt } }
  }
}"""


async def producthunt_topic(client: httpx.AsyncClient, cfg: Settings, topic: str, limit: int = 8) -> List[Dict[str, Any]]:
    slug = re.sub(r"[^a-z0-9]+", "-", (topic or "").lower()).strip("-")
    if not slug:
        return []
    resp = await client.post(
        "https://api.producthunt.com/v2/api/graphql",
        json={"query": _PH_QUERY, "variables": {"topic": slug, "first": limit}},
        headers={"Authorization": f"Bearer {cfg.producthunt_token.strip()}"},
    )
    resp.raise_for_status()
    edges = (((resp.json().get("data") or {}).get("posts") or {}).get("edges")) or []
    return [
        {
            "source": "producthunt",
            "title": _clean(e["node"].get("name"), 200),
            "snippet": _clean(e["node"].get("tagline")),
            "url": e["node"].get("url"),
            "score": int(e["node"].get("votesCount") or 0),
            "date": e["node"].get("createdAt"),
        }
        for e in edges
        if e.get("node")
    ]


async def search_all(
    query: str,
    *,
    topic: str = "",
    settings: Optional[Settings] = None,
    http_client: Optional[httpx.AsyncClient] = None,
) -> Dict[str, Any]:
    cfg = settings or get_settings()
    sources = enabled_sources(cfg)
    owns = http_client is None
    client = http_client or httpx.AsyncClient(timeout=20.0)
    tasks, names = [], []
    try:
        if "hackernews" in sources:
            tasks.append(search_hackernews(client, query)); names.append("hackernews")
        if "reddit" in sources:
            tasks.append(search_reddit(client, cfg, query)); names.append("reddit")
        if "producthunt" in sources and topic:
            tasks.append(producthunt_topic(client, cfg, topic)); names.append("producthunt")
        results = await asyncio.gather(*tasks, return_exceptions=True)
    finally:
        if owns:
            await client.aclose()
    items: List[Dict[str, Any]] = []
    errors: Dict[str, str] = {}
    for name, res in zip(names, results):
        if isinstance(res, Exception):
            logger.warning("Discovery source failed", extra={"source": name, "error": str(res)})
            errors[name] = "unavailable"
        else:
            items.extend(res)
    return {"items": items, "sources": names, "errors": errors}
