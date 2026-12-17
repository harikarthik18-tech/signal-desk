"""Phase 4: the human checkpoint, the editable report, delivery after approval, and run comparison."""

from typing import Any, Dict, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_owned_project, get_writable_user
from app.api.routes.runs import ACTIVE, owned_run, serialize, summary
from app.core.config import get_settings
from app.db.session import get_db
from app.models.project import Project
from app.models.run import Finding, Run
from app.models.user import User
from app.pipeline.state import now
from app.services import run_compare, run_report, run_review

router = APIRouter(tags=["review"])


class ReviewAction(BaseModel):
    action: Literal["approve_verified", "keep_pending"]


class FindingPatch(BaseModel):
    decision: Optional[Literal["pending", "kept", "dropped"]] = None
    edited_text: Optional[str] = Field(default=None, max_length=1000)


class ReportPatch(BaseModel):
    markdown: Optional[str] = Field(default=None, max_length=100_000)
    approve: Optional[bool] = None
    rebuild: bool = False


def _locked(exc: Exception) -> HTTPException:
    return HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc))


def _owned_finding(finding_id: int, user: User, db: Session) -> tuple:
    finding = db.get(Finding, finding_id)
    if finding is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Finding not found.")
    run = owned_run(finding.run_id, user, db)
    if run.status in ACTIVE:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Wait for the analysis to finish before reviewing.")
    return finding, run


@router.post("/api/runs/{run_id}/review")
def bulk_review(
    run_id: int, payload: ReviewAction, current_user: User = Depends(get_writable_user), db: Session = Depends(get_db)
) -> Dict[str, Any]:
    run = owned_run(run_id, current_user, db)
    if run.status in ACTIVE:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Wait for the analysis to finish before reviewing.")
    try:
        changed = run_review.bulk(db, run, current_user.id, payload.action)
    except run_review.ReviewLocked as exc:
        raise _locked(exc)
    db.commit()
    return {**serialize(db, run), "changed": changed}


@router.patch("/api/findings/{finding_id}")
def patch_finding(
    finding_id: int, payload: FindingPatch, current_user: User = Depends(get_writable_user), db: Session = Depends(get_db)
) -> Dict[str, Any]:
    finding, run = _owned_finding(finding_id, current_user, db)
    if payload.decision is None and payload.edited_text is None:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Nothing to change.")
    try:
        run_review.decide(db, run, finding, current_user.id, payload.decision, payload.edited_text)
    except run_review.ReviewLocked as exc:
        raise _locked(exc)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc))
    db.commit()
    return serialize(db, run)


@router.post("/api/findings/{finding_id}/challenge")
async def challenge_finding(
    finding_id: int, current_user: User = Depends(get_writable_user), db: Session = Depends(get_db)
) -> Dict[str, Any]:
    finding, run = _owned_finding(finding_id, current_user, db)
    try:
        result = await run_review.challenge(db, run, finding, get_settings())
    except run_review.ReviewLocked as exc:
        raise _locked(exc)
    db.commit()
    return {"finding_id": finding.id, "challenge": result}


def _report_ready(db: Session, run: Run) -> None:
    if run.status in ACTIVE:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="The analysis is still running.")
    c = run_review.counts(db, run.id)
    if sum(c.values()) == 0:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="There are no findings to report yet.")
    if c["pending"]:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Review the {c['pending']} remaining finding{'s' if c['pending'] != 1 else ''} first. The report is built only from what you keep.",
        )


def _ensure_draft(db: Session, run: Run, user: User) -> Project:
    project = db.get(Project, run.project_id)
    if not run.report_md:
        run.report_md = run_report.build_markdown(db, run, project, founder_fallback=user.full_name or "")
        run.report_edited = False
        run.report_stale = False
        db.commit()
    return project


@router.get("/api/runs/{run_id}/report")
def get_report(
    run_id: int,
    format: Literal["json", "md", "pdf"] = Query(default="json"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """409 until every finding is decided. Downloading MD or PDF counts as exporting: decisions become final."""
    run = owned_run(run_id, current_user, db)
    _report_ready(db, run)
    project = _ensure_draft(db, run, current_user)
    if format == "json":
        return {
            **summary(db, run),
            "markdown": run.report_md,
            "edited": run.report_edited,
            "stale": run.report_stale,
            "deliver_to": run_report.connected_delivery(db, project.id),
        }
    if not current_user.is_demo and run.report_exported_at is None:
        run.report_exported_at = now()
        run_review.audit(db, run.id, "exported", {"format": format})
        db.commit()
    filename = run_report.report_filename(project.name, run, format)
    headers = {"Content-Disposition": f'attachment; filename="{filename}"'}
    if format == "md":
        return Response(content=run.report_md, media_type="text/markdown; charset=utf-8", headers=headers)
    return Response(content=run_report.markdown_to_pdf(run.report_md, f"{project.name} – {run.title}"), media_type="application/pdf", headers=headers)


@router.patch("/api/runs/{run_id}/report")
def patch_report(
    run_id: int, payload: ReportPatch, current_user: User = Depends(get_writable_user), db: Session = Depends(get_db)
) -> Dict[str, Any]:
    run = owned_run(run_id, current_user, db)
    _report_ready(db, run)
    project = _ensure_draft(db, run, current_user)
    if payload.rebuild:
        run.report_md = run_report.build_markdown(db, run, project, founder_fallback=current_user.full_name or "")
        run.report_edited = False
        run.report_stale = False
        run.report_approved_at = None
        run_review.audit(db, run.id, "report_rebuilt", {})
    if payload.markdown is not None and payload.markdown.strip() and payload.markdown != run.report_md:
        run.report_md = payload.markdown
        run.report_edited = True
        run.report_approved_at = None
        run_review.audit(db, run.id, "report_edited", {"length": len(payload.markdown)})
    if payload.approve is not None:
        run.report_approved_at = now() if payload.approve else None
        run_review.audit(db, run.id, "report_approved" if payload.approve else "report_unapproved", {})
    db.commit()
    return get_report(run_id, "json", current_user, db)


@router.post("/api/runs/{run_id}/deliver/{connector}")
async def deliver_report(
    run_id: int, connector: str, current_user: User = Depends(get_writable_user), db: Session = Depends(get_db)
) -> Dict[str, Any]:
    """Send the approved report to a connected Slack or Telegram. Blocked until the founder approves it."""
    run = owned_run(run_id, current_user, db)
    _report_ready(db, run)
    if run.report_approved_at is None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Approve the report before sending it anywhere.")
    try:
        await run_report.deliver(db, run.project_id, connector, run.report_md or "")
    except run_report.DeliveryError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc))
    run_review.audit(db, run.id, "delivered", {"connector": connector})
    db.commit()
    return {"delivered": True, "connector": connector}


@router.get("/api/projects/{project_id}/runs/compare")
def compare_runs(
    a: int = Query(...),
    b: int = Query(...),
    project: Project = Depends(get_owned_project),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    if a == b:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Pick two different analyses.")
    run_a, run_b = owned_run(a, current_user, db), owned_run(b, current_user, db)
    if run_a.project_id != project.id or run_b.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Analysis not found in this project.")
    return run_compare.compare(db, run_a, run_b)
