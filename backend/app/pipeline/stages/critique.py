"""S6 CRITIQUE: devil's advocate, unknowns, questions only the founder can answer."""

from typing import Any, Dict, List

from sqlalchemy import select

from app.models.run import Finding
from app.pipeline import llm
from app.pipeline.prompts import CRITIQUE_SYSTEM, SECTION_LABELS, critique_user
from app.pipeline.stages.plan import light
from app.pipeline.state import RunState, loads


def _list(value: Any, n: int = 5) -> List[str]:
    if not isinstance(value, list):
        return []
    return [" ".join(str(v).split())[:300] for v in value if str(v).strip()][:n]


def fallback(state: RunState, sections_json: Dict[str, Any]) -> Dict[str, Any]:
    missing = [SECTION_LABELS[s] for s, v in sections_json.items() if v.get("status") in ("unavailable", "failed")]
    unknowns = [f"{name}: the AI analysis was unavailable, only sources are listed." for name in missing]
    questions = [
        "Which customer segment will you talk to first, and how will you reach them?",
        "What would make a customer switch from what they use today?",
        "What price have customers already said yes to?",
    ]
    if not state.profile.get("business_model"):
        questions.append("How do you plan to charge: subscription, per use, or something else?")
    return {"headline": "", "devils_advocate": [], "unknowns": unknowns, "questions_for_you": questions, "memory_suggestions": [], "origin": "template"}


async def run(state: RunState) -> Dict[str, Any]:
    with state.factory() as db:
        rows = db.scalars(select(Finding).where(Finding.run_id == state.run_id).order_by(Finding.id)).all()
        findings = [{"section": f.section, "verified": f.verified, "claim": f.claim} for f in rows]
        from app.models.run import Run

        sections_json = loads(db.get(Run, state.run_id).sections_json, {})
    data = await llm.complete_json(CRITIQUE_SYSTEM, critique_user(state.context_text, findings[:40]), light(state.settings), state.budget)
    if data:
        critique = {
            "headline": " ".join(str(data.get("headline") or "").split())[:300],
            "devils_advocate": _list(data.get("devils_advocate")),
            "unknowns": _list(data.get("unknowns")),
            "questions_for_you": _list(data.get("questions_for_you")),
            "memory_suggestions": _list(data.get("memory_suggestions"), 3),
            "origin": "ai",
        }
    else:
        critique = fallback(state, sections_json)
    from app.pipeline.state import dumps

    state.set_run(critique_json=dumps(critique))
    return {"source": critique["origin"]}
