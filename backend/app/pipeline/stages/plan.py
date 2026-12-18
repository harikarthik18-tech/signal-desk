"""S2 PLAN: research questions, competitors and search queries (editable)."""

from typing import Any, Dict, List

from app.models.run import SECTIONS
from app.pipeline import llm
from app.pipeline.prompts import PLAN_SYSTEM, plan_user
from app.pipeline.state import RunState

MAX_QUESTIONS = 6
MAX_COMPETITORS = 6
REQUIRED = ("market", "competitors", "customers", "risks")


def _s(value: Any, limit: int = 300) -> str:
    return " ".join(str(value or "").split())[:limit]


def light(settings):
    """Plans and critiques run on the smaller open-weight model."""
    if settings.groq_api_key and settings.groq_secondary_model:
        return settings.model_copy(update={"groq_primary_model": settings.groq_secondary_model})
    return settings


def heuristic(profile: Dict[str, Any]) -> Dict[str, Any]:
    product = _s(profile.get("product") or profile.get("idea") or profile.get("startup_name") or "this product", 80)
    customer = _s(profile.get("target_customer") or "customers", 60)
    region = _s(profile.get("region") or "", 40)
    industry = _s(profile.get("industry") or product, 60)
    where = f" in {region}" if region else ""
    competitors = [{"name": _s(n, 80), "url": ""} for n in (profile.get("known_competitors") or [])][:MAX_COMPETITORS]
    return {
        "questions": [
            {"text": f"How big and how fast-growing is the market for {product}{where}?", "section": "market"},
            {"text": f"Who already sells {product} and what do they charge?", "section": "competitors"},
            {"text": f"What do {customer} complain about today?", "section": "customers"},
            {"text": f"Which gaps are competitors leaving open for {customer}?", "section": "opportunities"},
            {"text": f"What regulation or market risks apply{where}?", "section": "risks"},
        ],
        "competitors": competitors,
        "queries": [
            {"q": f"{industry} market size growth{where}", "sections": ["market"]},
            {"q": f"{product} competitors alternatives pricing", "sections": ["competitors", "opportunities"]},
            {"q": f"{customer} problems with {product}", "sections": ["customers", "opportunities"]},
            {"q": f"{industry} regulation risks{where}", "sections": ["risks"]},
            {"q": f"{industry} trends 2026", "sections": ["market", "opportunities"]},
        ],
    }


def sanitize(raw: Dict[str, Any], profile: Dict[str, Any], *, include_known: bool = True) -> Dict[str, Any]:
    """Clamp an LLM or user-edited plan to the schema and the caps.

    ``include_known=False`` for founder edits, so a removed competitor stays removed.
    """
    base = heuristic(profile)
    questions = []
    for q in raw.get("questions") or []:
        q = q if isinstance(q, dict) else {"text": q}
        text = _s(q.get("text"))
        if text:
            section = q.get("section") if q.get("section") in SECTIONS else "market"
            questions.append({"text": text, "section": section})
    questions = questions[:MAX_QUESTIONS] or base["questions"]

    competitors: List[Dict[str, str]] = []
    seen = set()
    known = [{"name": n, "url": ""} for n in (profile.get("known_competitors") or [])] if include_known else []
    for c in [*(raw.get("competitors") or []), *known]:
        c = c if isinstance(c, dict) else {"name": c}
        name = _s(c.get("name"), 80)
        url = _s(c.get("url"), 300)
        if name and name.lower() not in seen:
            seen.add(name.lower())
            competitors.append({"name": name, "url": url if url.startswith(("http://", "https://")) else ""})
    competitors = competitors[:MAX_COMPETITORS]

    queries = []
    for q in raw.get("queries") or []:
        q = q if isinstance(q, dict) else {"q": q}
        text = _s(q.get("q"), 160)
        sections = [s for s in (q.get("sections") or []) if s in SECTIONS] or ["market"]
        if text:
            queries.append({"q": text, "sections": sections})
    queries = queries[: llm.MAX_SEARCHES]
    # Every core section needs at least one search of its own; at the cap, the most-covered section gives one up.
    for base_q in base["queries"]:
        needed = [s for s in base_q["sections"] if s in REQUIRED]
        covered = {s for q in queries for s in q["sections"]}
        if not needed or covered.issuperset(needed):
            continue
        if len(queries) >= llm.MAX_SEARCHES:
            counts = {s: sum(s in q["sections"] for q in queries) for s in SECTIONS}
            drop = max(range(len(queries)), key=lambda i: (min(counts[s] for s in queries[i]["sections"]), i))
            queries.pop(drop)
        queries.append(base_q)
    return {"questions": questions, "competitors": competitors, "queries": queries[: llm.MAX_SEARCHES] or base["queries"]}


async def run(state: RunState) -> Dict[str, Any]:
    data = await llm.complete_json(PLAN_SYSTEM, plan_user(state.context_text), light(state.settings), state.budget)
    source = "ai" if data else "template"
    state.plan = sanitize(data or {}, state.profile)
    state.plan["origin"] = source
    return {"source": source, "questions": len(state.plan["questions"]), "competitors": len(state.plan["competitors"])}
