"""Chat about an analysis: corrections re-run only what they affect; questions are answered from the findings."""

import re
from typing import Any, Dict, List, Optional

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.models.project import Project
from app.models.run import Finding, Run, RunMessage, RunSource
from app.pipeline import llm
from app.pipeline.prompts import ANSWER_SYSTEM, answer_user
from app.pipeline.stages.context import profile_lines
from app.pipeline.stages.plan import light
from app.pipeline.state import dumps, loads
from app.services import intake as intake_service
from app.services import profile as profile_service

# Which profile fields force which re-run.
FULL_RERUN = {"region", "target_customer", "product", "idea", "industry", "business_model"}
SIZING = {"employee_count", "company_size_band", "stage"}
_WORD = re.compile(r"[a-zA-Zà-ÿ]{4,}")


def plan_rerun(run: Run, changes: List[Dict[str, Any]], before: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Map profile changes to the smallest re-run. Returns execute() kwargs or None."""
    fields = {c["field"] for c in changes}
    if fields & FULL_RERUN:
        return {"start": "plan", "label": "the plan, searches and every section"}
    if "known_competitors" in fields:
        new_list = next(c["value"] for c in changes if c["field"] == "known_competitors") or []
        plan = loads(run.plan_json, {})
        known = {c["name"].lower() for c in plan.get("competitors", [])} | {
            str(n).lower() for n in (before.get("known_competitors") or [])
        }
        added = [n for n in new_list if str(n).lower() not in known]
        if not added:
            return None
        plan.setdefault("competitors", [])
        for name in added:
            plan["competitors"].append({"name": name, "url": ""})
        plan["competitors"] = plan["competitors"][-6:]
        run.plan_json = dumps(plan)
        return {
            "start": "research",
            "sections": ["competitors"],
            "only_queries": [{"q": f"{n} pricing features reviews", "sections": ["competitors"], "competitor": n} for n in added],
            "label": f"Competitors (adding {', '.join(added)})",
        }
    if fields & SIZING:
        return {"start": "analyze", "sections": ["competitors"], "label": "the Competitors comparison for your new size and stage"}
    return None


def findings_text(db: Session, run_id: int) -> List[str]:
    rows = db.execute(
        select(Finding, RunSource.ref)
        .outerjoin(RunSource, RunSource.id == Finding.source_id)
        .where(Finding.run_id == run_id, Finding.decision != "dropped")
        .order_by(Finding.section, Finding.id)
    ).all()
    out = []
    for f, ref in rows:
        cite = f"[{ref}]" if ref else "[no source]"
        out.append(f"{cite} ({f.section}, {f.verified}) {f.edited_text or f.claim}")
    return out


def _fallback_answer(question: str, lines: List[str]) -> str:
    words = {w.lower() for w in _WORD.findall(question)}
    scored = sorted(lines, key=lambda l: -sum(1 for w in _WORD.findall(l.lower()) if w in words))
    best = [l for l in scored[:3] if any(w in l.lower() for w in words)]
    if not best:
        return "The AI is unavailable right now and none of the findings match that question. Try again in a minute."
    return "The AI is unavailable right now. The closest findings are:\n\n" + "\n".join(f"- {l}" for l in best)


async def answer(db: Session, run: Run, question: str, settings: Settings) -> str:
    lines = findings_text(db, run.id)
    if not lines:
        return "There are no findings yet. Wait for the analysis to finish, or retry a section from its page."
    values = profile_service.current_values(db, run.project_id)
    context = "STARTUP PROFILE:\n" + "\n".join(profile_lines(values))
    text = await llm.complete_text(
        ANSWER_SYSTEM, answer_user(context, "\n".join(lines[:60]), question), light(settings), llm.Budget(max_calls=1)
    )
    return (text or "").strip() or _fallback_answer(question, lines)


async def process(
    db: Session, run: Run, project: Project, content: str, settings: Settings
) -> Dict[str, Any]:
    """Handle one founder message (already stored). Returns {"reply", "rerun"}; the caller schedules the re-run."""
    before = profile_service.current_values(db, project.id)
    changes = await intake_service.apply_chat_edit(db, project, content, settings=settings)
    if changes:
        summary = ", ".join(f"{c['label']} → {_fmt(c['value'])}" for c in changes)
        rerun = plan_rerun(run, changes, before)
        busy = run.status in ("queued", "running")
        if rerun and busy:
            reply = f"Updated {summary}. The analysis is still running, so re-run it when it finishes."
            rerun = None
        elif rerun:
            reply = f"Updated {summary}. Re-running {rerun['label']} now; everything else stays as it is."
        else:
            reply = f"Updated {summary}. Nothing needs re-running; it's used from the next analysis."
        return {"reply": reply, "rerun": rerun, "changes": changes}
    return {"reply": await answer(db, run, content, settings), "rerun": None, "changes": []}


def _fmt(value: Any) -> str:
    if isinstance(value, list):
        return ", ".join(str(v) for v in value)
    return str(value)


def add_message(db: Session, run_id: int, role: str, content: str, meta: Optional[Dict[str, Any]] = None) -> RunMessage:
    msg = RunMessage(run_id=run_id, role=role, content=content[:8000], meta=dumps(meta) if meta else None)
    db.add(msg)
    db.flush()
    return msg
