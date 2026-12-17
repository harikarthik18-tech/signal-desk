"""Account → Data: export everything, delete the account."""

import json
from typing import Any, Dict

from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_writable_user
from app.core.security import verify_password
from app.db.session import get_db
from app.models.connector import ProjectConnector
from app.models.knowledge import Memory
from app.models.profile import ProjectProfileEntry
from app.models.project import Project
from app.models.run import Run, RunEvent
from app.models.user import User
from app.api.routes.runs import serialize
from app.pipeline.state import loads, now
from app.services import connectors as connector_service

router = APIRouter(prefix="/api/account", tags=["account"])


class DeleteAccount(BaseModel):
    password: str = Field(min_length=1, max_length=200)
    confirm: str = Field(min_length=1, max_length=20)


def _iso(dt):
    return dt.isoformat() if dt else None


@router.get("/export")
def export_account(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> Response:
    """Everything stored about this account, as JSON. Connector secrets are never included."""
    projects_out = []
    for p in db.scalars(select(Project).where(Project.user_id == current_user.id).order_by(Project.id)):
        profile = [
            {"field": e.field, "value": loads(e.value, e.value), "source": e.source, "version": e.version, "created_at": _iso(e.created_at)}
            for e in db.scalars(select(ProjectProfileEntry).where(ProjectProfileEntry.project_id == p.id).order_by(ProjectProfileEntry.id))
        ]
        connectors = [
            {k: v for k, v in connector_service.serialize(c.type, c).items() if k in ("type", "status", "settings", "credential_hint", "connected_at")}
            for c in db.scalars(select(ProjectConnector).where(ProjectConnector.project_id == p.id))
        ]
        runs = []
        for r in db.scalars(select(Run).where(Run.project_id == p.id).order_by(Run.id)):
            data = serialize(db, r)
            data["report_markdown"] = r.report_md
            data["events"] = [
                {"type": e.type, "payload": loads(e.payload, None), "at": _iso(e.created_at)}
                for e in db.scalars(select(RunEvent).where(RunEvent.run_id == r.id).order_by(RunEvent.id))
                if e.type not in ("stage", "section")  # progress noise; decisions and actions are kept
            ]
            runs.append(data)
        projects_out.append(
            {"id": p.id, "name": p.name, "status": p.status, "deleted_at": _iso(p.deleted_at), "created_at": _iso(getattr(p, "created_at", None)),
             "intake": loads(p.intake_state, None), "profile": profile, "connectors": connectors, "runs": runs}
        )
    memories = [
        {"id": m.id, "project_id": m.project_id, "kind": m.kind, "content": m.content, "source": m.source, "pinned": m.pinned, "created_at": _iso(m.created_at)}
        for m in db.scalars(select(Memory).where(Memory.user_id == current_user.id).order_by(Memory.id))
    ]
    body = {
        "exported_at": now().isoformat(),
        "user": {"id": current_user.id, "email": current_user.email, "full_name": current_user.full_name, "created_at": _iso(current_user.created_at)},
        "projects": projects_out,
        "memories": memories,
    }
    return Response(
        content=json.dumps(body, ensure_ascii=False, indent=2, default=str),
        media_type="application/json",
        headers={"Content-Disposition": 'attachment; filename="signaldesk-export.json"'},
    )


@router.delete("")
def delete_account(payload: DeleteAccount, current_user: User = Depends(get_writable_user), db: Session = Depends(get_db)) -> Dict[str, Any]:
    """Permanently deletes the account and everything in it (database cascades). Needs the password and "DELETE"."""
    if payload.confirm.strip().upper() != "DELETE":
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail='Type DELETE to confirm.')
    if not verify_password(payload.password, current_user.hashed_password):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="That password is not correct.")
    db.execute(delete(User).where(User.id == current_user.id))
    db.commit()
    return {"deleted": True}
