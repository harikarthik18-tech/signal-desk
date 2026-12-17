"""S5 VERIFY: code (not the model) checks every quote against the text we fetched."""

from typing import Any, Dict

from sqlalchemy import select

from app.models.run import Finding, RunSource
from app.pipeline.state import RunState
from app.pipeline.tools import verify as verify_tool


def section_confidence(total: int, verified: int, sources: int) -> str:
    if total and verified >= 3 and sources >= 3 and verified / total >= 0.5:
        return "high"
    if verified >= 1:
        return "medium"
    return "low"


def run(state: RunState) -> Dict[str, Any]:
    stats: Dict[str, Dict[str, int]] = {}
    with state.factory() as db:
        sources = {s.id: s for s in db.scalars(select(RunSource).where(RunSource.run_id == state.run_id))}
        rows = db.scalars(
            select(Finding).where(Finding.run_id == state.run_id, Finding.section.in_(state.sections))
        ).all()
        for f in rows:
            src = sources.get(f.source_id)
            f.verified = verify_tool.check(f.quote, (src.text or src.snippet) if src else None, src is not None)
            s = stats.setdefault(f.section, {"total": 0, "verified": 0, "sources": set()})
            s["total"] += 1
            s["verified"] += f.verified == verify_tool.VERIFIED
            if src:
                s["sources"].add(src.id)
        db.commit()
    with state.factory() as db:
        from app.models.run import Run
        from app.pipeline.state import loads

        analyzed = loads(db.get(Run, state.run_id).sections_json, {})
    totals = {"verified": 0, "unverified": 0}
    for section in state.sections:
        s = stats.get(section)
        if not s:
            if analyzed.get(section, {}).get("status") == "analyzed":
                state.section(section, "done", count=0, verified=0, sources=0, confidence="low")
            continue
        conf = section_confidence(s["total"], s["verified"], len(s["sources"]))
        state.section(
            section, "done", count=s["total"], verified=s["verified"], sources=len(s["sources"]), confidence=conf
        )
        totals["verified"] += s["verified"]
        totals["unverified"] += s["total"] - s["verified"]
    return totals
