"""Phase 3: start an analysis, follow it live, edit its plan, chat about it."""

import asyncio
import json
import time
from datetime import date, datetime, time as dt_time, timedelta
from typing import Any, Dict, List, Literal, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_owned_project, get_writable_user
from app.core.config import get_settings
from app.db.session import get_db, get_session_factory
from app.models.project import Project
from app.models.run import SECTIONS, Finding, Run, RunEvent, RunMessage, RunSource
from app.models.user import User
from app.pipeline import chat as run_chat
from app.pipeline import orchestrator
from app.pipeline.stages import plan as plan_stage
from app.pipeline.state import dumps, loads, now
from app.services import knowledge as knowledge_service
from app.services import profile as profile_service

router = APIRouter(tags=["runs"])

ACTIVE = ("queued", "running")
RESTORE_WINDOW = timedelta(days=30)
STALE_AFTER = timedelta(minutes=10)


# --- schemas -------------------------------------------------------------------

class StartRun(BaseModel):
    plan_pause: bool = False
    title: Optional[str] = Field(default=None, max_length=200)


class PlanQuestion(BaseModel):
    text: str = Field(min_length=1, max_length=300)
    section: str = "market"


class PlanCompetitor(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    url: str = Field(default="", max_length=300)


class PlanQuery(BaseModel):
    q: str = Field(min_length=1, max_length=160)
    sections: List[str] = []


class PlanEdit(BaseModel):
    questions: List[PlanQuestion] = Field(default_factory=list, max_length=6)
    competitors: List[PlanCompetitor] = Field(default_factory=list, max_length=6)
    queries: Optional[List[PlanQuery]] = Field(default=None, max_length=6)
    rerun: bool = True


class Rerun(BaseModel):
    start: Literal["research", "analyze", "critique"] = "analyze"
    sections: Optional[List[str]] = None


class RunPatch(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=200)
    pinned: Optional[bool] = None


class MessageIn(BaseModel):
    content: str = Field(min_length=1, max_length=2000)


class RememberIn(BaseModel):
    text: str = Field(min_length=3, max_length=1000)


# --- helpers -------------------------------------------------------------------

def _iso(dt) -> Optional[str]:
    if dt is None:
        return None
    return dt.isoformat() if dt.tzinfo else dt.isoformat() + "Z"


def owned_run(run_id: int, user: User, db: Session, *, include_deleted: bool = False) -> Run:
    stmt = (
        select(Run)
        .join(Project, Project.id == Run.project_id)
        .where(Run.id == run_id, Project.user_id == user.id, Project.deleted_at.is_(None))
    )
    if not include_deleted:
        stmt = stmt.where(Run.deleted_at.is_(None))
    run = db.scalar(stmt)
    if run is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Analysis not found.")
    return run


def ensure_editable(run: Run) -> None:
    """Once a report is exported its findings are final: re-running would silently change them."""
    if run.report_exported_at is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This analysis's report was exported, so it is final. Start a new analysis instead.",
        )


def review_state(run: Run, decided: Dict[str, int]) -> str:
    if run.report_exported_at:
        return "exported"
    if run.report_approved_at:
        return "approved"
    if run.reviewed_at:
        return "reviewed"
    if sum(v for k, v in decided.items() if k != "pending"):
        return "in_progress"
    return "not_started"


def _audit(db: Session, run_id: int, type_: str, payload: Dict[str, Any]) -> None:
    db.add(RunEvent(run_id=run_id, type=type_, payload=dumps(payload)))


def _expire_stale(db: Session, project_id: int) -> None:
    """A run left 'running' by a server restart must not block new runs forever."""
    cutoff = now() - STALE_AFTER
    for run in db.scalars(select(Run).where(Run.project_id == project_id, Run.status.in_(ACTIVE))):
        started = run.started_at or run.created_at
        if started is not None and started.tzinfo is None:
            started = started.replace(tzinfo=cutoff.tzinfo)
        if started and started < cutoff:
            run.status, run.error = "failed", "Interrupted (server restarted). Start a new analysis."
    db.flush()


def merge_competitor_queries(queries: List[Dict[str, Any]], added: List[str], removed: set, cap: int = 6) -> List[Dict[str, Any]]:
    """Drop searches about removed competitors, add one per new competitor, stay within the search cap.

    When the cap is reached, general searches give way first; new competitors share one combined search last.
    """
    kept = [q for q in queries if not any(r and r in str(q.get("q", "")).lower() for r in removed)]
    extra = [{"q": f"{n} pricing features reviews", "sections": ["competitors"]} for n in added]
    if len(kept) + len(extra) <= cap:
        return kept + extra
    combined = [{"q": " vs ".join(added[:3]) + " pricing", "sections": ["competitors"]}] if added else []
    while kept and len(kept) + len(combined) > cap:
        general = [i for i, q in enumerate(kept) if q.get("sections") != ["competitors"]]
        kept.pop(general[-1] if general else len(kept) - 1)
    return kept + combined


def _schedule(background: BackgroundTasks, factory, run_id: int, **kwargs: Any) -> None:
    kwargs.pop("label", None)
    background.add_task(orchestrator.execute, run_id, factory=factory, **kwargs)


def summary(db: Session, run: Run) -> Dict[str, Any]:
    counts = dict(
        db.execute(
            select(Finding.section, func.count()).where(Finding.run_id == run.id).group_by(Finding.section)
        ).all()
    )
    decided = dict(
        db.execute(select(Finding.decision, func.count()).where(Finding.run_id == run.id).group_by(Finding.decision)).all()
    )
    decided = {k: int(decided.get(k, 0)) for k in ("pending", "kept", "edited", "dropped")}
    pending = decided["pending"]
    return {
        "id": run.id,
        "project_id": run.project_id,
        "title": run.title,
        "status": run.status,
        "pinned": run.pinned,
        "plan_pause": run.plan_pause,
        "counts": {s: int(counts.get(s, 0)) for s in SECTIONS},
        "pending_review": int(pending),
        "decisions": decided,
        "review_state": review_state(run, decided),
        "reviewed_at": _iso(run.reviewed_at),
        "report_approved_at": _iso(run.report_approved_at),
        "report_exported_at": _iso(run.report_exported_at),
        "deleted_at": _iso(run.deleted_at),
        "created_at": _iso(run.created_at),
        "started_at": _iso(run.started_at),
        "finished_at": _iso(run.finished_at),
    }


def serialize(db: Session, run: Run) -> Dict[str, Any]:
    sources = list(db.scalars(select(RunSource).where(RunSource.run_id == run.id).order_by(RunSource.ref)))
    ref_of = {s.id: s.ref for s in sources}
    findings = db.scalars(select(Finding).where(Finding.run_id == run.id).order_by(Finding.id)).all()
    messages = db.scalars(select(RunMessage).where(RunMessage.run_id == run.id).order_by(RunMessage.id)).all()
    plan = loads(run.plan_json, {})
    return {
        **summary(db, run),
        "plan": plan or None,
        "stages": loads(run.stage_status_json, {}),
        "sections": loads(run.sections_json, {}),
        "critique": loads(run.critique_json, None),
        "timings": loads(run.timings_json, {}),
        "usage": {"calls": run.calls, "searches": run.searches, "fetches": run.fetches, "tokens_estimated": run.tokens},
        "error": run.error,
        "sources": [
            {
                "id": s.id,
                "ref": s.ref,
                "kind": s.kind,
                "url": s.url,
                "title": s.title,
                "snippet": (s.snippet or "")[:300],
                "fetched": s.fetched,
                "sections": [x for x in (s.sections or "").split(",") if x],
            }
            for s in sources
        ],
        "findings": [
            {
                "id": f.id,
                "section": f.section,
                "claim": f.claim,
                "quote": f.quote,
                "source_ref": ref_of.get(f.source_id),
                "confidence": f.confidence,
                "verified": f.verified,
                "decision": f.decision,
                "edited_text": f.edited_text,
                "detail": loads(f.detail_json, {}),
                "challenge": loads(f.challenge_json, None),
                "decided_at": _iso(f.decided_at),
            }
            for f in findings
        ],
        "messages": [
            {"id": m.id, "role": m.role, "content": m.content, "meta": loads(m.meta, None), "created_at": _iso(m.created_at)}
            for m in messages
        ],
    }


# --- routes --------------------------------------------------------------------

@router.post("/api/projects/{project_id}/runs", status_code=status.HTTP_201_CREATED)
def start_run(
    payload: StartRun,
    background: BackgroundTasks,
    project: Project = Depends(get_owned_project),
    _user: User = Depends(get_writable_user),
    db: Session = Depends(get_db),
    factory=Depends(get_session_factory),
) -> Dict[str, Any]:
    _expire_stale(db, project.id)
    if db.scalar(select(Run.id).where(Run.project_id == project.id, Run.status.in_(ACTIVE), Run.deleted_at.is_(None))):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="An analysis is already running for this project.")
    n = (db.scalar(select(func.count()).where(Run.project_id == project.id)) or 0) + 1
    run = Run(
        project_id=project.id,
        title=(payload.title or f"Analysis #{n}").strip()[:200],
        status="queued",
        plan_pause=payload.plan_pause,
    )
    db.add(run)
    db.flush()
    _audit(db, run.id, "run_started", {"plan_pause": payload.plan_pause})
    db.commit()
    db.refresh(run)
    _schedule(background, factory, run.id, start="context")
    return summary(db, run)


@router.get("/api/projects/{project_id}/runs")
def list_runs(
    q: Optional[str] = Query(default=None, max_length=100),
    status_filter: Optional[str] = Query(default=None, alias="status", max_length=20),
    since: Optional[date] = Query(default=None),
    until: Optional[date] = Query(default=None),
    deleted: bool = Query(default=False),
    project: Project = Depends(get_owned_project),
    db: Session = Depends(get_db),
) -> List[Dict[str, Any]]:
    """History: newest first, pinned on top. ``deleted=true`` lists the bin (restorable for 30 days)."""
    stmt = select(Run).where(Run.project_id == project.id)
    stmt = stmt.where(Run.deleted_at.is_not(None)) if deleted else stmt.where(Run.deleted_at.is_(None))
    if q and q.strip():
        stmt = stmt.where(Run.title.ilike(f"%{q.strip()}%"))
    if since:
        stmt = stmt.where(Run.created_at >= datetime.combine(since, dt_time.min))
    if until:
        stmt = stmt.where(Run.created_at < datetime.combine(until + timedelta(days=1), dt_time.min))
    rows = db.scalars(stmt.order_by(Run.pinned.desc(), Run.created_at.desc(), Run.id.desc())).all()
    out = [summary(db, r) for r in rows]
    if status_filter:
        out = [r for r in out if status_filter in (r["status"], r["review_state"])]
    return out


@router.delete("/api/runs/{run_id}")
def delete_run(run_id: int, current_user: User = Depends(get_writable_user), db: Session = Depends(get_db)) -> Dict[str, Any]:
    run = owned_run(run_id, current_user, db)
    if run.status in ACTIVE:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Wait for the analysis to finish before deleting it.")
    run.deleted_at = now()
    _audit(db, run.id, "deleted", {})
    db.commit()
    return summary(db, run)


@router.post("/api/runs/{run_id}/restore")
def restore_run(run_id: int, current_user: User = Depends(get_writable_user), db: Session = Depends(get_db)) -> Dict[str, Any]:
    run = owned_run(run_id, current_user, db, include_deleted=True)
    if run.deleted_at is None:
        return summary(db, run)
    deleted_at = run.deleted_at if run.deleted_at.tzinfo else run.deleted_at.replace(tzinfo=now().tzinfo)
    if now() - deleted_at > RESTORE_WINDOW:
        raise HTTPException(status_code=status.HTTP_410_GONE, detail="Deleted more than 30 days ago; it can no longer be restored.")
    run.deleted_at = None
    _audit(db, run.id, "restored", {})
    db.commit()
    return summary(db, run)


@router.get("/api/runs/{run_id}")
def get_run(run_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> Dict[str, Any]:
    return serialize(db, owned_run(run_id, current_user, db))


@router.patch("/api/runs/{run_id}")
def patch_run(
    run_id: int, payload: RunPatch, current_user: User = Depends(get_writable_user), db: Session = Depends(get_db)
) -> Dict[str, Any]:
    run = owned_run(run_id, current_user, db)
    if payload.title is not None:
        _audit(db, run.id, "renamed", {"from": run.title, "to": payload.title.strip()})
        run.title = payload.title.strip()
    if payload.pinned is not None:
        run.pinned = payload.pinned
    db.commit()
    return summary(db, run)


@router.get("/api/runs/{run_id}/sources/{ref}")
def get_source(
    run_id: int, ref: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> Dict[str, Any]:
    run = owned_run(run_id, current_user, db)
    src = db.scalar(select(RunSource).where(RunSource.run_id == run.id, RunSource.ref == ref))
    if src is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Source not found.")
    return {
        "ref": src.ref,
        "kind": src.kind,
        "url": src.url,
        "title": src.title,
        "fetched": src.fetched,
        "text": (src.text or src.snippet or "")[:20000],
    }


@router.get("/api/runs/{run_id}/stream")
async def stream_run(
    run_id: int,
    after: int = Query(default=0, ge=0),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    factory=Depends(get_session_factory),
) -> StreamingResponse:
    """Server-sent events: stage / section / plan / run events, then ``end`` once the run settles."""
    owned_run(run_id, current_user, db)

    async def events():
        last = after
        deadline = time.monotonic() + 600
        idle = 0
        while True:
            with factory() as s:
                rows = s.scalars(
                    select(RunEvent).where(RunEvent.run_id == run_id, RunEvent.id > last).order_by(RunEvent.id)
                ).all()
                state = s.scalar(select(Run.status).where(Run.id == run_id))
            for e in rows:
                last = e.id
                yield f"id: {e.id}\nevent: {e.type}\ndata: {e.payload or '{}'}\n\n"
            if state not in ACTIVE:
                yield f"event: end\ndata: {json.dumps({'status': state})}\n\n"
                return
            if time.monotonic() > deadline:
                return
            idle = 0 if rows else idle + 1
            if idle and idle % 15 == 0:
                yield ": keep-alive\n\n"
            await asyncio.sleep(0.8)

    return StreamingResponse(events(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@router.patch("/api/runs/{run_id}/plan")
def edit_plan(
    run_id: int,
    payload: PlanEdit,
    background: BackgroundTasks,
    current_user: User = Depends(get_writable_user),
    db: Session = Depends(get_db),
    factory=Depends(get_session_factory),
) -> Dict[str, Any]:
    run = owned_run(run_id, current_user, db)
    ensure_editable(run)
    if run.status in ACTIVE:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Wait for the analysis to finish before editing its plan.")
    old = loads(run.plan_json, {})
    values = profile_service.current_values(db, run.project_id)
    queries = [q.model_dump() for q in payload.queries] if payload.queries is not None else list(old.get("queries", []))
    old_names = {c.get("name", "").lower() for c in old.get("competitors", [])}
    added = [c.name for c in payload.competitors if c.name.lower() not in old_names]
    removed = old_names - {c.name.lower() for c in payload.competitors}
    queries = merge_competitor_queries(queries, added, removed)
    plan = plan_stage.sanitize(
        {
            "questions": [q.model_dump() for q in payload.questions],
            "competitors": [c.model_dump() for c in payload.competitors],
            "queries": queries,
        },
        values,
        include_known=False,
    )
    plan.update({"origin": old.get("origin", "template"), "edited": True})
    run.plan_json = dumps(plan)
    _audit(db, run.id, "plan_edited", {"added_competitors": added})
    resume = run.status == "awaiting_plan"
    if payload.rerun or resume:
        run.status = "queued"
    db.commit()
    if payload.rerun or resume:
        _schedule(background, factory, run.id, start="research")
    return serialize(db, run)


@router.post("/api/runs/{run_id}/rerun")
def rerun(
    run_id: int,
    payload: Rerun,
    background: BackgroundTasks,
    current_user: User = Depends(get_writable_user),
    db: Session = Depends(get_db),
    factory=Depends(get_session_factory),
) -> Dict[str, Any]:
    run = owned_run(run_id, current_user, db)
    ensure_editable(run)
    if run.status in ACTIVE:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This analysis is already running.")
    sections = [s for s in (payload.sections or SECTIONS) if s in SECTIONS]
    if not sections:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Unknown section.")
    run.status = "queued"
    _audit(db, run.id, "rerun", {"start": payload.start, "sections": sections})
    db.commit()
    _schedule(background, factory, run.id, start=payload.start, sections=sections)
    return summary(db, run)


async def _reply(db: Session, run: Run, project: Project, content: str, background: BackgroundTasks, factory) -> Dict[str, Any]:
    result = await run_chat.process(db, run, project, content, get_settings())
    rerun_kwargs = result["rerun"]
    if rerun_kwargs and run.report_exported_at is not None:
        result["reply"] = result["reply"].split(". Re-running")[0] + (
            ". This analysis's report was exported, so it stays as it is; run a new analysis to use the change."
        )
        rerun_kwargs = None
    run_chat.add_message(
        db, run.id, "assistant", result["reply"],
        {"changes": result["changes"], "rerun": rerun_kwargs.get("label") if rerun_kwargs else None},
    )
    if rerun_kwargs:
        run.status = "queued"
        _audit(db, run.id, "rerun", {"start": rerun_kwargs["start"], "sections": rerun_kwargs.get("sections"), "by": "chat"})
    db.commit()
    if rerun_kwargs:
        _schedule(background, factory, run.id, **rerun_kwargs)
    data = serialize(db, run)
    data["project_name"] = project.name
    return data


@router.post("/api/runs/{run_id}/messages")
async def post_message(
    run_id: int,
    payload: MessageIn,
    background: BackgroundTasks,
    current_user: User = Depends(get_writable_user),
    db: Session = Depends(get_db),
    factory=Depends(get_session_factory),
) -> Dict[str, Any]:
    run = owned_run(run_id, current_user, db)
    project = db.get(Project, run.project_id)
    run_chat.add_message(db, run.id, "user", payload.content.strip())
    return await _reply(db, run, project, payload.content.strip(), background, factory)


@router.patch("/api/runs/{run_id}/messages/{message_id}")
async def edit_message(
    run_id: int,
    message_id: int,
    payload: MessageIn,
    background: BackgroundTasks,
    current_user: User = Depends(get_writable_user),
    db: Session = Depends(get_db),
    factory=Depends(get_session_factory),
) -> Dict[str, Any]:
    """Edit & resend: replace the message, drop everything after it, answer again."""
    run = owned_run(run_id, current_user, db)
    msg = db.scalar(select(RunMessage).where(RunMessage.id == message_id, RunMessage.run_id == run.id))
    if msg is None or msg.role != "user":
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Message not found.")
    for later in db.scalars(select(RunMessage).where(RunMessage.run_id == run.id, RunMessage.id > msg.id)):
        db.delete(later)
    msg.content = payload.content.strip()
    msg.meta = dumps({"edited": True})
    db.flush()
    project = db.get(Project, run.project_id)
    return await _reply(db, run, project, msg.content, background, factory)


@router.delete("/api/runs/{run_id}/messages/{message_id}")
def delete_message(
    run_id: int,
    message_id: int,
    current_user: User = Depends(get_writable_user),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    """Undo a message turn: delete this user message and everything after it."""
    run = owned_run(run_id, current_user, db)
    msg = db.scalar(select(RunMessage).where(RunMessage.id == message_id, RunMessage.run_id == run.id))
    if msg is None or msg.role != "user":
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Message not found.")
    for later in db.scalars(select(RunMessage).where(RunMessage.run_id == run.id, RunMessage.id >= msg.id)):
        db.delete(later)
    _audit(db, run.id, "message_undone", {"message_id": message_id})
    db.commit()
    project = db.get(Project, run.project_id)
    data = serialize(db, run)
    data["project_name"] = project.name if project else ""
    return data


@router.post("/api/runs/{run_id}/remember", status_code=status.HTTP_201_CREATED)
async def remember_insight(
    run_id: int, payload: RememberIn, current_user: User = Depends(get_writable_user), db: Session = Depends(get_db)
) -> Dict[str, Any]:
    """Save a suggested insight to the Knowledge Hub (project-scoped), only when the founder clicks."""
    run = owned_run(run_id, current_user, db)
    memory = await knowledge_service.remember(
        db, current_user.id, payload.text.strip(), kind="insight", source="analysis", project_id=run.project_id
    )
    _audit(db, run.id, "remembered", {"text": payload.text.strip()[:200]})
    db.commit()
    return {"saved": memory is not None, "id": getattr(memory, "id", None)}
