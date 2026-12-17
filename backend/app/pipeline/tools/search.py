"""Web search: Tavily (free tier), DuckDuckGo HTML as the fallback.

Every call is counted against the run budget by the caller.
"""

from typing import Any, Dict, List
from urllib.parse import parse_qs, unquote, urlparse

import httpx
from bs4 import BeautifulSoup

from app.core.config import Settings
from app.core.logging import get_logger
from app.services.tavily import tavily_search

logger = get_logger(__name__)

_DDG_URL = "https://html.duckduckgo.com/html/"
_UA = "Mozilla/5.0 (compatible; SignalDeskResearch/1.0; +https://signaldesk.app)"


def _ddg_target(href: str) -> str:
    """DuckDuckGo wraps results as //duckduckgo.com/l/?uddg=<encoded url>."""
    if href.startswith("//"):
        href = "https:" + href
    parsed = urlparse(href)
    if parsed.netloc.endswith("duckduckgo.com") and parsed.path.startswith("/l/"):
        target = parse_qs(parsed.query).get("uddg", [""])[0]
        return unquote(target)
    return href


def parse_ddg(html: str, limit: int) -> List[Dict[str, Any]]:
    soup = BeautifulSoup(html or "", "html.parser")
    out: List[Dict[str, Any]] = []
    for block in soup.select(".result"):
        link = block.select_one("a.result__a")
        if not link or not link.get("href"):
            continue
        url = _ddg_target(link["href"])
        if not url.startswith(("http://", "https://")) or "duckduckgo.com" in urlparse(url).netloc:
            continue
        snippet = block.select_one(".result__snippet")
        out.append(
            {
                "title": link.get_text(" ", strip=True)[:300] or url,
                "url": url,
                "content": snippet.get_text(" ", strip=True) if snippet else "",
                "score": 0.0,
            }
        )
        if len(out) >= limit:
            break
    return out


async def duckduckgo_search(query: str, limit: int = 5) -> List[Dict[str, Any]]:
    try:
        async with httpx.AsyncClient(timeout=15.0, headers={"User-Agent": _UA}) as client:
            resp = await client.post(_DDG_URL, data={"q": query[:300]})
            if resp.status_code >= 400:
                return []
            return parse_ddg(resp.text, limit)
    except Exception as exc:
        logger.warning("DuckDuckGo search failed", extra={"error": str(exc)})
        return []


async def web_search(query: str, settings: Settings, limit: int = 5) -> Dict[str, Any]:
    """Returns {"results": [...], "provider": "tavily"|"duckduckgo"|"none"}."""
    results: List[Dict[str, Any]] = []
    if (settings.tavily_api_key or "").strip():
        results = await tavily_search(query, max_results=limit, settings=settings)
        if results:
            return {"results": results, "provider": "tavily"}
    results = await duckduckgo_search(query, limit)
    return {"results": results, "provider": "duckduckgo" if results else "none"}
