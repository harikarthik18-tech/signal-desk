"""Activities for the Temporal Research Agent workflow.

These are deliberately small, deterministic units that wrap plain
functions (no Temporal types inside). The workflow in
``app.workflows.research`` orchestrates them; Celery scan tasks are
untouched and keep using the collector/analyzer services directly.

When Temporal is disabled (default) these functions are also directly
unit-testable without a Temporal server.
"""

from datetime import datetime, timezone
from urllib.parse import urlparse

try:
    from temporalio import activity
except ImportError:  # pragma: no cover - optional when TEMPORAL_ENABLED=false
    class _NoOpActivity:
        @staticmethod
        def defn(fn):
            return fn

    activity = _NoOpActivity()  # type: ignore[assignment]

from app.core.config import get_settings
from app.services.pii_guard import sanitize_value
from app.services.tavily import tavily_search
from app.services.url_guard import UnsafeURLError, validate_public_url_sync

_STOPWORDS = {
    "the", "and", "for", "with", "this", "that", "they", "them", "then",
    "than", "have", "has", "had", "are", "was", "were", "but", "not", "you",
    "your", "our", "their", "its", "it", "is", "to", "of", "in", "on", "a",
    "an", "we", "my", "me", "so", "very", "just", "really", "because",
    "when", "what", "how", "can", "could", "would", "should", "from",
    "about", "more", "much", "will", "all", "one",
}


def _text(inputs: dict, key: str) -> str:
    return str((inputs or {}).get(key) or "").strip()


@activity.defn
async def understand_objective(inputs: dict) -> dict:
    safe_inputs, _ = sanitize_value(inputs or {}, surface="workflow_input", allow_block=False)
    return {
        "topic": _text(safe_inputs, "topic"),
        "startup_name": _text(safe_inputs, "startupName"),
        "industry": _text(safe_inputs, "industry"),
        "target_location": _text(safe_inputs, "targetLocation"),
        "target_audience": _text(safe_inputs, "targetAudience"),
        "objective": _text(safe_inputs, "objective"),
        "instructions": _text(safe_inputs, "instructions"),
    }


@activity.defn
async def identify_information(understood: dict) -> dict:
    needed = []
    if understood.get("industry"):
        needed.append(f"Market size/demand signals for {understood['industry']}")
    if understood.get("target_location"):
        needed.append(f"Localized competitors and pricing in {understood['target_location']}")
    if understood.get("target_audience"):
        needed.append(f"Problems reported by {understood['target_audience']}")
    needed.append("Competitor pricing, features and positioning from public pages")
    needed.append("Customer feedback themes with verbatim evidence")
    return {"information_needed": needed}


@activity.defn
async def collect_sources(inputs: dict) -> dict:
    raw_urls = [
        line.strip()
        for line in str(inputs.get("sourceUrls") or "").splitlines()
        if line.strip()
    ]
    sources = []
    rejected = []
    for url in raw_urls:
        candidate = url if url.startswith(("http://", "https://")) else f"https://{url}"
        try:
            validate_public_url_sync(candidate)
        except UnsafeURLError as exc:
            rejected.append({"url": url, "reason": str(exc)})
            continue
        except Exception as exc:  # DNS etc. — recorded, never fatal
            rejected.append({"url": url, "reason": str(exc)})
            continue
        sources.append(
            {
                "url": candidate,
                "title": urlparse(candidate).hostname or candidate,
                "retrieved_at": datetime.now(timezone.utc).isoformat(),
            }
        )
    if get_settings().tavily_api_key:
        safe_inputs, _ = sanitize_value(inputs or {}, surface="workflow_search", allow_block=False)
        query_parts = [
            _text(safe_inputs, "topic"),
            _text(safe_inputs, "industry"),
            _text(safe_inputs, "targetLocation"),
            _text(safe_inputs, "objective"),
        ]
        search_query = " ".join(p for p in query_parts if p).strip()
        if search_query:
            seen_urls = {s["url"] for s in sources}
            web_hits = await tavily_search(search_query, max_results=5)
            for hit in web_hits:
                url = hit.get("url", "")
                if url and url not in seen_urls:
                    try:
                        validate_public_url_sync(url)
                    except Exception:
                        continue
                    seen_urls.add(url)
                    sources.append(
                        {
                            "url": url,
                            "title": hit.get("title") or urlparse(url).hostname or url,
                            "snippet": hit.get("content") or "",
                            "retrieved_at": datetime.now(timezone.utc).isoformat(),
                        }
                    )

    missing = []
    if not sources:
        missing.append("No usable source URLs provided — findings are a research plan, not collected evidence.")
    return {"sources": sources, "rejected": rejected, "missing": missing}


def _themes_from_text(text: str) -> list:
    counts: dict = {}
    for word in "".join(c if c.isalnum() or c.isspace() else " " for c in text.lower()).split():
        if len(word) >= 4 and word not in _STOPWORDS:
            counts[word] = counts.get(word, 0) + 1
    return [
        {"theme": w, "mentions": n}
        for w, n in sorted(counts.items(), key=lambda kv: kv[1], reverse=True)[:6]
    ]


@activity.defn
async def analyze_information(payload: dict) -> dict:
    inputs = payload.get("inputs") or {}
    corpus = " ".join(
        [
            _text(inputs, "topic"),
            _text(inputs, "objective"),
            _text(inputs, "instructions"),
            _text(inputs, "targetAudience"),
        ]
    )
    return {"themes": _themes_from_text(corpus)}


@activity.defn
async def identify_trends(payload: dict) -> dict:
    understood = payload.get("understood") or {}
    industry = understood.get("industry") or "the target industry"
    location = understood.get("target_location") or "the target location"
    return {
        "trends": [
            f"Verify demand signals for {industry} in {location} with dated sources before quoting any market size.",
            "Track competitor pricing/feature changes over time — repeated changes signal strategy shifts.",
        ]
    }


@activity.defn
async def identify_competitors(payload: dict) -> dict:
    sources = (payload.get("collected") or {}).get("sources") or []
    competitors = [
        {"name": s["title"], "url": s["url"]} for s in sources
    ]
    return {
        "competitors": competitors,
        "missing": []
        if competitors
        else ["No competitor source URLs provided — add them in Competitor Analysis."],
    }


@activity.defn
async def identify_customer_problems(payload: dict) -> dict:
    themes = (payload.get("analysis") or {}).get("themes") or []
    return {
        "problems": [
            {"theme": t["theme"], "mentions": t["mentions"]} for t in themes
        ]
    }


@activity.defn
async def discover_opportunities(payload: dict) -> dict:
    problems = (payload.get("problems") or {}).get("problems") or []
    opportunities = [
        {
            "title": f"Solve the \"{p['theme']}\" problem",
            "why": f"Recurring theme in the research inputs ({p['mentions']} mention(s)).",
            "uncertainty": "Validate with at least 5 customer interviews before building.",
        }
        for p in problems[:3]
    ]
    return {"opportunities": opportunities}


@activity.defn
async def generate_findings(payload: dict) -> dict:
    understood = payload.get("understood") or {}
    collected = payload.get("collected") or {}
    sources = collected.get("sources") or []
    source_urls = [s["url"] for s in sources]
    problems = (payload.get("problems") or {}).get("problems") or []
    opportunities = (payload.get("opportunities") or {}).get("opportunities") or []

    findings = [
        {
            "title": "Market trends to verify",
            "summary": "; ".join((payload.get("trends") or {}).get("trends") or []),
            "category": "market",
            "evidence": source_urls,
            "confidence": "low — plan-level, needs sourced verification",
        },
        {
            "title": "Customer problems",
            "summary": ", ".join(p["theme"] for p in problems)
            or "No problem themes could be extracted from the inputs.",
            "category": "customer",
            "evidence": source_urls,
            "confidence": "low — derived from founder-provided text only",
        },
        {
            "title": "Opportunities",
            "summary": "; ".join(o["title"] for o in opportunities) or "No opportunities derived yet.",
            "category": "opportunity",
            "evidence": source_urls,
            "confidence": "hypothesis — requires founder validation",
        },
    ]
    lines = [
        f"RESEARCH FINDINGS — {understood.get('topic') or 'Untitled research'}",
        f"Startup: {understood.get('startup_name')} · Industry: {understood.get('industry')} · Location: {understood.get('target_location')}",
        "",
        "FINDINGS",
        *[f"• {f['title']}: {f['summary']}" for f in findings],
        "",
        "SOURCES",
        *( [f"• {u}" for u in source_urls] or ["• None provided — add source URLs or tracked competitor pages."] ),
        "",
        "LIMITATIONS: Draft produced by the Temporal research workflow from founder inputs "
        "and validated public URLs only. Every finding requires founder approval in the "
        "Human Review Center before use in any report.",
    ]
    return {"findings": findings, "output": "\n".join(lines)}
