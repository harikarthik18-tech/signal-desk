from typing import Any, Dict, List, Optional

import httpx

from app.core.config import Settings, get_settings
from app.core.logging import get_logger
from app.services.pii_guard import guard_text

logger = get_logger(__name__)

_TAVILY_SEARCH_URL = "https://api.tavily.com/search"


async def tavily_search(
    query: str,
    *,
    max_results: int = 5,
    search_depth: str = "basic",
    settings: Optional[Settings] = None,
    http_client: Optional[httpx.AsyncClient] = None,
) -> List[Dict[str, Any]]:
    """Query Tavily Search API and return normalized public web results."""
    cfg = settings or get_settings()
    api_key = (cfg.tavily_api_key or "").strip()
    clean_query = guard_text(
        (query or "").strip(),
        surface="tavily_search",
        settings=cfg,
        allow_block=False,
    ).sanitized_text
    if not api_key or not clean_query:
        return []

    payload = {
        "api_key": api_key,
        "query": clean_query[:400],
        "max_results": max(1, min(10, int(max_results))),
        "search_depth": search_depth,
        "include_answer": False,
        "include_raw_content": False,
    }

    owns_client = http_client is None
    client = http_client or httpx.AsyncClient(timeout=20.0)
    try:
        resp = await client.post(_TAVILY_SEARCH_URL, json=payload)
        if resp.status_code < 200 or resp.status_code >= 300:
            logger.warning(
                "Tavily search returned non-2xx status",
                extra={"status_code": resp.status_code, "query": clean_query[:80]},
            )
            return []
        body = resp.json()
        raw_results = body.get("results") if isinstance(body, dict) else None
        if not isinstance(raw_results, list):
            return []
        results: List[Dict[str, Any]] = []
        for item in raw_results:
            if not isinstance(item, dict):
                continue
            url = str(item.get("url") or "").strip()
            if not url:
                continue
            results.append(
                {
                    "title": str(item.get("title") or url).strip(),
                    "url": url,
                    "content": str(item.get("content") or "").strip(),
                    "score": float(item.get("score") or 0.0),
                }
            )
        return results
    except Exception as exc:
        logger.warning("Tavily search failed", extra={"error": str(exc)})
        return []
    finally:
        if owns_client:
            await client.aclose()
