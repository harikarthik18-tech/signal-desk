"""Runs the six stages for one analysis.

    S1 context → S2 plan → S3 research → S4 analyze → S5 verify → S6 critique

- Each stage has a 90 s limit and records status, timing and a note.
- A failing stage is recorded and the rest continue with what exists
  (no plan → template plan; no research → sections show "AI summary unavailable").
- ``start`` + ``sections`` re-run only the affected stages: e.g. a team-size
  change re-analyzes Competitors without searching again.
- With "check the plan first", the run stops after S2 as ``awaiting_plan``.
"""

import asyncio
import time
from typing import Any, Callable, Dict, List, Optional

from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.logging import get_logger
from app.models.project import Project
from app.models.run import SECTIONS, Run
from app.pipeline.llm import Budget
from app.pipeline.stages import analyze, context, critique, plan, research, verify
from app.pipeline.state import STAGES, RunState, dumps, loads, now

logger = get_logger(__name__)

STAGE_TIMEOUT = 90.0

# Which stages each starting point re-runs. Context is cheap and always rebuilt
# (it feeds every prompt) unless a run starts exactly at a later stage.
RUNS_FROM = {
    "context": list(STAGES),
    "plan": list(STAGES),
    "research": ["context", "research", "analyze", "verify", "critique"],
    "analyze": ["context", "analyze", "verify", "critique"],
    "critique": ["context", "critique"],
}

_IMPLS = {
    "context": context.run,
    "plan": plan.run,
    "research": research.run,
    "analyze": analyze.run,
    "verify": verify.run,
    "critique": critique.run,
}


def stages_for(start: str) -> List[str]:
    return list(RUNS_FROM.get(start, STAGES))


async def _run_stage(state: RunState, name: str) -> bool:
    state.stage(name, "running")
    t0 = time.monotonic()
    try:
        impl = _IMPLS[name]
        result = impl(state)
        if asyncio.iscoroutine(result):
            result = await asyncio.wait_for(result, timeout=STAGE_TIMEOUT)
        ms = int((time.monotonic() - t0) * 1000)
        state.stage(name, "done", ms=ms, **({"info": result} if isinstance(result, dict) else {}))
        state.update_json("timings_json", name, {"ms": ms})
        return True
    except asyncio.TimeoutError:
        state.stage(name, "failed", ms=int((time.monotonic() - t0) * 1000), error="Took longer than 90 seconds.")
    except Exception as exc:  # noqa: BLE001 - one stage must never take the run down
        logger.exception("Pipeline stage failed", extra={"stage": name})
        state.stage(name, "failed", ms=int((time.monotonic() - t0) * 1000), error=type(exc).__name__)
    return False


def _final_status(sections_json: Dict[str, Any]) -> str:
    statuses = [sections_json.get(s, {}).get("status") for s in SECTIONS]
    if all(s == "done" for s in statuses):
        return "completed"
    if any(s == "done" for s in statuses):
        return "partial"
    return "failed"


async def execute(
    run_id: int,
    *,
    start: str = "context",
    sections: Optional[List[str]] = None,
    only_queries: Optional[List[Dict[str, Any]]] = None,
    factory: Callable[[], Session],
    settings: Optional[Settings] = None,
) -> None:
    cfg = settings or get_settings()
    with factory() as db:
        run = db.get(Run, run_id)
        if run is None:
            return
        project = db.get(Project, run.project_id)
        state = RunState(
            run_id=run.id,
            project_id=run.project_id,
            user_id=project.user_id,
            settings=cfg,
            factory=factory,
            budget=Budget(),
            sections=[s for s in (sections or SECTIONS) if s in SECTIONS],
            plan=loads(run.plan_json, {}),
            only_queries=only_queries,
        )
        pause = run.plan_pause and start in ("context", "plan")
        run.status = "running"
        run.error = None
        run.finished_at = None
        if start in ("context", "plan"):
            run.started_at = now()
            run.timings_json = None
        if start != "critique":  # findings will change: the review and report start again for what changed
            run.reviewed_at = None
            run.report_approved_at = None
            run.report_md = None if not run.report_edited else run.report_md
            run.report_stale = bool(run.report_edited)
        db.commit()
    state.emit("run", {"status": "running", "start": start, "sections": state.sections})

    order = stages_for(start)
    t0 = time.monotonic()
    try:
        # Clear what this execution will rebuild.
        if "research" in order and only_queries is None:
            state.clear_sources()
        elif "analyze" in order:
            state.clear_findings(state.sections)
        for name in order:
            if name == "plan":
                ok = await _run_stage(state, "plan")
                if not ok:
                    state.plan = plan.sanitize({}, state.profile)
                    state.plan["origin"] = "template"
                state.set_run(plan_json=dumps({**state.plan, "edited": False}))
                state.emit("plan", {"origin": state.plan.get("origin")})
                if pause:
                    state.set_run(status="awaiting_plan")
                    state.emit("run", {"status": "awaiting_plan"})
                    return
                continue
            if name == "research" and not state.plan.get("queries"):
                state.plan = plan.sanitize(state.plan, state.profile, include_known=False)
            if name == "analyze":
                for s in state.sections:
                    state.section(s, "queued", count=0)
            await _run_stage(state, name)
    finally:
        state.save_budget()
        with factory() as db:
            run = db.get(Run, run_id)
            if run.status != "awaiting_plan":
                run.status = _final_status(loads(run.sections_json, {}))
                run.finished_at = now()
                timings = loads(run.timings_json, {})
                timings["total"] = {"ms": int((time.monotonic() - t0) * 1000)}
                if state.budget.notes:
                    timings["caps"] = state.budget.notes
                run.timings_json = dumps(timings)
            status = run.status
            db.commit()
        if status != "awaiting_plan":
            state.emit("run", {"status": status})
        if status in ("completed", "partial"):
            try:
                from app.services.telegram_bot import notify_run_finished

                with factory() as db:
                    await notify_run_finished(db, run_id, cfg)
            except Exception as exc:
                logger.warning("Telegram run completion notification failed: %s", exc)
