"""Welcome conversation for a project (Phase 2), plus plain-language profile edits."""

from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_owned_project, get_writable_user
from app.db.session import get_db
from app.models.project import Project
from app.models.user import User
from app.services import intake as intake_service

router = APIRouter(prefix="/api/projects/{project_id}", tags=["intake"])


class IntakeAnswer(BaseModel):
    message: Optional[str] = Field(default=None, max_length=2000)
    chip: Optional[str] = Field(default=None, max_length=200)
    skip: bool = False
    help: bool = False
    connectors: Optional[Dict[str, Dict[str, Any]]] = None


class ChatEdit(BaseModel):
    message: str = Field(min_length=1, max_length=2000)


class IntakeUndo(BaseModel):
    transcript_index: Optional[int] = Field(default=None, ge=0)


@router.get("/intake")
def get_intake(
    region_hint: Optional[str] = Query(default=None, max_length=60),
    project: Project = Depends(get_owned_project),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    """The conversation so far; starts it on first open. ``region_hint`` comes from the browser locale."""
    if current_user.is_demo:
        state = intake_service.load_state(project) or {"step": "done", "transcript": []}
        return intake_service.view(db, project, current_user, state)
    state = intake_service.start(db, project, current_user, region_hint)
    db.commit()
    return intake_service.view(db, project, current_user, state)


@router.post("/intake")
async def post_intake(
    payload: IntakeAnswer,
    project: Project = Depends(get_owned_project),
    current_user: User = Depends(get_writable_user),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    """Answer the open question: typed ``message``, a tapped ``chip``, ``skip``, or ``connectors``."""
    try:
        state = await intake_service.answer(
            db,
            project,
            current_user,
            message=payload.message,
            chip=payload.chip,
            skip=payload.skip,
            help=payload.help,
            connectors=payload.connectors,
        )
    except intake_service.IntakeError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    db.commit()
    return intake_service.view(db, project, current_user, state)


@router.post("/intake/restart")
def restart_intake(
    project: Project = Depends(get_owned_project),
    current_user: User = Depends(get_writable_user),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    """Walk through the welcome chat again; current answers stay until replaced."""
    state = intake_service.restart(db, project, current_user)
    db.commit()
    return intake_service.view(db, project, current_user, state)


@router.post("/intake/undo")
def undo_intake(
    payload: Optional[IntakeUndo] = None,
    project: Project = Depends(get_owned_project),
    current_user: User = Depends(get_writable_user),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    """Undo the last answer (or rewind to before ``transcript_index``) in the welcome conversation."""
    try:
        state = intake_service.undo(
            db,
            project,
            current_user,
            transcript_index=payload.transcript_index if payload else None,
        )
    except intake_service.IntakeError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    db.commit()
    return intake_service.view(db, project, current_user, state)


@router.post("/chat-edit")
async def chat_edit(
    payload: ChatEdit,
    project: Project = Depends(get_owned_project),
    current_user: User = Depends(get_writable_user),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    """"We're 8 people now" → profile edits. ``handled`` is False when nothing changed."""
    changed = await intake_service.apply_chat_edit(db, project, payload.message)
    db.commit()
    if not changed:
        return {"handled": False, "changes": [], "reply": None}
    parts = []
    for c in changed:
        value = c["value"]
        if isinstance(value, list):
            value = ", ".join(str(v) for v in value)
        parts.append(f"{c['label']} → {value}")
    return {
        "handled": True,
        "changes": changed,
        "reply": "Updated " + "; ".join(parts) + ". You can see or undo it in What I know.",
        "project_name": project.name,
    }
