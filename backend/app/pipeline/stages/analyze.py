"""S4 ANALYZE: one strict-JSON LLM pass per section, run in parallel. One failing section never blocks another."""

import asyncio
import re
from typing import Any, Dict, List, Optional

from app.core.logging import get_logger
from app.models.run import Finding, RunSource
from app.pipeline import llm
from app.pipeline.prompts import analyze_system, analyze_user, wrap_source
from app.pipeline.stages.plan import light
from app.pipeline.state import RunState, dumps

logger = get_logger(__name__)

SOURCES_PER_SECTION = 6
EXCERPT_CHARS = 1400
MAX_FINDINGS = 8
CONCURRENCY = 2
RETRY_DELAY = 12.0  # seconds; lets a free-tier rate limit recover once
SECTION_TIMEOUT = 90.0
HEAVY = {"market", "competitors", "customers"}
_WORD = re.compile(r"[a-zA-Zà-ÿ]{4,}")


def keywords(state: RunState, section: str) -> set:
    bag = " ".join(str(v) for v in state.profile.values() if isinstance(v, (str, int)))
    bag += " " + " ".join(q["text"] for q in state.plan.get("questions", []) if q.get("section") == section)
    bag += " " + " ".join(c["name"] for c in state.plan.get("competitors", [])) if section == "competitors" else ""
    return {w.lower() for w in _WORD.findall(bag)}


def excerpt(text: str, words: set, limit: int = EXCERPT_CHARS) -> str:
    """The most relevant paragraphs, in original order, so quotes stay verbatim."""
    text = text or ""
    if len(text) <= limit:
        return text
    paras = [p.strip() for p in re.split(r"\n\s*\n|\n", text) if len(p.strip()) > 40]
    scored = sorted(range(len(paras)), key=lambda i: -sum(1 for w in _WORD.findall(paras[i].lower()) if w in words))
    keep, size = set(), 0
    for i in scored:
        if size + len(paras[i]) > limit:
            continue
        keep.add(i)
        size += len(paras[i]) + 1
    return "\n".join(paras[i] for i in sorted(keep)) or text[:limit]


def pick_sources(sources: List[RunSource], section: str) -> List[RunSource]:
    def relevant(s: RunSource) -> bool:
        tags = set((s.sections or "").split(","))
        return section in tags or section in ("opportunities", "risks")

    pool = [s for s in sources if relevant(s) and (s.text or s.snippet)]
    if not pool:  # nothing tagged for this section: let the model look across everything we read
        pool = [s for s in sources if s.text or s.snippet]
    if section == "customers":
        pool.sort(key=lambda s: (s.kind != "discussion", not s.fetched))
    else:
        pool.sort(key=lambda s: (not s.fetched, s.kind == "discussion"))
    return pool[:SOURCES_PER_SECTION]


def _clean_findings(data: Dict[str, Any], by_ref: Dict[int, RunSource]) -> List[Dict[str, Any]]:
    out = []
    for f in (data.get("findings") or [])[:MAX_FINDINGS]:
        if not isinstance(f, dict):
            continue
        claim = " ".join(str(f.get("claim") or "").split())[:600]
        if not claim:
            continue
        try:
            ref = int(str(f.get("source", "")).strip("[] "))
        except ValueError:
            ref = None
        detail = f.get("detail") if isinstance(f.get("detail"), dict) else {}
        confidence = f.get("confidence") if f.get("confidence") in ("high", "medium", "low") else "medium"
        out.append(
            {
                "claim": claim,
                "quote": " ".join(str(f.get("quote") or "").split())[:600],
                "source_id": by_ref[ref].id if ref in by_ref else None,
                "confidence": confidence,
                "detail": {k: str(v)[:300] for k, v in detail.items() if v not in (None, "")},
            }
        )
    return out


async def analyze_section(state: RunState, section: str, sources: List[RunSource], sem: asyncio.Semaphore) -> None:
    state.section(section, "running")
    chosen = pick_sources(sources, section)
    if not chosen:
        state.section(section, "unavailable", count=0, note="No sources were found for this section.")
        return
    words = keywords(state, section)
    block = "\n\n".join(wrap_source(s.ref, s.url, s.title, excerpt(s.text or s.snippet or "", words)) for s in chosen)
    settings = state.settings if section in HEAVY else light(state.settings)
    data: Optional[Dict[str, Any]] = None
    async with sem:
        for attempt in range(2):
            data = await llm.complete_json(analyze_system(section), analyze_user(state.context_text, block), settings, state.budget)
            if data or attempt or state.budget.calls >= state.budget.max_calls:
                break
            await asyncio.sleep(RETRY_DELAY)
    if not data:
        state.section(section, "unavailable", count=0, note="AI summary unavailable. The sources we read are listed below.")
        return
    findings = _clean_findings(data, {s.ref: s for s in chosen})
    with state.factory() as db:
        for f in findings:
            db.add(
                Finding(
                    run_id=state.run_id,
                    section=section,
                    claim=f["claim"],
                    quote=f["quote"] or None,
                    source_id=f["source_id"],
                    confidence=f["confidence"],
                    detail_json=dumps(f["detail"]) if f["detail"] else None,
                )
            )
        db.commit()
    note = " ".join(str(data.get("note") or "").split())[:300]
    state.section(section, "analyzed", count=len(findings), note=note)


async def run(state: RunState) -> Dict[str, Any]:
    sources = state.sources()
    sem = asyncio.Semaphore(CONCURRENCY)

    async def guarded(section: str) -> None:
        try:
            await asyncio.wait_for(analyze_section(state, section, sources, sem), timeout=SECTION_TIMEOUT)
        except Exception as exc:
            logger.warning("Section analysis failed", extra={"section": section, "error": str(exc)})
            state.section(section, "failed", count=0, note="This section failed. Retry it on its own.")

    await asyncio.gather(*[guarded(s) for s in state.sections])
    return {"sections": state.sections}
