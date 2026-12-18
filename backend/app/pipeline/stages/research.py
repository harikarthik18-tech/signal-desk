"""S3 RESEARCH: web search → page reading → public discussions, all in parallel and capped."""

import asyncio
from typing import Any, Dict, List

from app.core.logging import get_logger
from app.pipeline.state import RunState
from app.pipeline.tools import fetch as fetch_tool
from app.pipeline.tools import search as search_tool
from app.services.integrations import discovery

logger = get_logger(__name__)

PER_QUERY = 5
FETCH_CONCURRENCY = 6
MAX_DISCUSSIONS = 8
MAX_COMPETITOR_PAGES = 3


async def _search(state: RunState, query: Dict[str, Any]) -> Dict[str, Any]:
    if not state.budget.take("searches"):
        return {"query": query, "results": [], "provider": "capped"}
    try:
        res = await search_tool.web_search(query["q"], state.settings, limit=PER_QUERY)
    except Exception as exc:
        logger.warning("Search failed", extra={"error": str(exc)})
        res = {"results": [], "provider": "error"}
    return {"query": query, **res}


async def _discussions(state: RunState) -> List[Dict[str, Any]]:
    if not discovery.enabled_sources(state.settings):
        return []
    phrase = " ".join(
        str(state.profile.get(k) or "") for k in ("product", "industry") if state.profile.get(k)
    )[:80] or str(state.profile.get("idea") or "")[:80]
    if not phrase:
        return []
    try:
        res = await discovery.search_all(phrase, topic=str(state.profile.get("industry") or ""), settings=state.settings)
    except Exception:
        return []
    out = []
    for item in (res.get("items") or [])[:MAX_DISCUSSIONS]:
        text = f"{item.get('title', '')}\n{item.get('snippet', '')}".strip()
        out.append(
            {
                "kind": "discussion",
                "url": item.get("url"),
                "title": f"{item.get('source', 'discussion').title()}: {item.get('title', '')}"[:300],
                "snippet": item.get("snippet", ""),
                "text": text,
                "fetched": True,
                "sections": ["customers", "opportunities", "risks"],
            }
        )
    return out


async def run(state: RunState) -> Dict[str, Any]:
    queries = state.only_queries if state.only_queries is not None else state.plan.get("queries", [])
    discussions_task = asyncio.create_task(_discussions(state)) if state.only_queries is None else None
    searched = await asyncio.gather(*[_search(state, q) for q in queries])

    # Candidates: competitor home pages first, then search results round-robin so every query gets pages.
    candidates: List[Dict[str, Any]] = []
    competitor_names = {c["name"].lower() for c in state.plan.get("competitors", [])}
    targets = state.plan.get("competitors", []) if state.only_queries is None else [
        c for c in state.plan.get("competitors", []) if c.get("name", "").lower() in {q.get("competitor", "").lower() for q in queries}
    ]
    for comp in targets[:MAX_COMPETITOR_PAGES]:
        if comp.get("url"):
            candidates.append({"url": comp["url"], "title": comp["name"], "snippet": "", "sections": ["competitors"]})
    for rank in range(PER_QUERY):
        for block in searched:
            results = block["results"]
            if rank < len(results):
                r = results[rank]
                candidates.append(
                    {"url": r["url"], "title": r.get("title") or r["url"], "snippet": r.get("content", ""), "sections": block["query"]["sections"]}
                )

    merged: Dict[str, Dict[str, Any]] = {}
    for c in candidates:
        key = c["url"].rstrip("/")
        if key in merged:
            merged[key]["sections"] = sorted(set(merged[key]["sections"]) | set(c["sections"]))
            merged[key]["snippet"] = merged[key]["snippet"] or c["snippet"]
        else:
            merged[key] = {**c, "sections": list(c["sections"])}
    ordered = list(merged.values())

    sem = asyncio.Semaphore(FETCH_CONCURRENCY)

    async def read(item: Dict[str, Any]) -> Dict[str, Any]:
        if not state.budget.take("fetches"):
            return {**item, "kind": "web", "text": item["snippet"], "fetched": False}
        async with sem:
            try:
                page = await asyncio.wait_for(fetch_tool.fetch_page(item["url"], state.settings), timeout=25)
            except Exception:
                page = None
        if page and page.text:
            return {**item, "kind": "web", "text": page.text, "fetched": True}
        return {**item, "kind": "web", "text": item["snippet"], "fetched": False, "note": page.note if page else "timeout"}

    read_items = await asyncio.gather(*[read(i) for i in ordered])
    discussions = await discussions_task if discussions_task else []

    connector_items = [
        {**d, "sections": ["market", "competitors", "customers", "opportunities", "risks"], "snippet": d["text"][:300]}
        for d in state.connector_docs
    ] if state.only_queries is None else []
    rows = state.add_sources([*connector_items, *read_items, *discussions])
    providers = sorted({b.get("provider", "none") for b in searched})
    blocked = sum(1 for i in read_items if not i.get("fetched"))
    return {
        "sources": len(rows),
        "pages_read": sum(1 for i in read_items if i.get("fetched")),
        "discussions": len(discussions),
        "search_provider": ",".join(providers),
        "snippet_only": blocked,
        "competitors_known": len(competitor_names),
    }
