"""Optional per-project connectors. Secrets are encrypted and never returned."""

from typing import Any, Dict, List

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_owned_project, get_writable_user
from app.db.session import get_db
from app.models.project import Project
from app.models.user import User
from app.services import connectors as connector_service
from app.services.connectors import ConnectorError

router = APIRouter(prefix="/api/projects/{project_id}/connectors", tags=["connectors"])


class ConnectorValues(BaseModel):
    values: Dict[str, Any] = Field(default_factory=dict)


def _fail(exc: Exception, db: Session) -> HTTPException:
    db.rollback()
    return HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc))


@router.get("")
def list_project_connectors(
    project: Project = Depends(get_owned_project),
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> List[Dict[str, Any]]:
    return connector_service.list_connectors(db, project)


@router.post("/{ctype}/connect")
def connect_connector(
    ctype: str,
    payload: ConnectorValues,
    project: Project = Depends(get_owned_project),
    _: User = Depends(get_writable_user),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    try:
        result = connector_service.connect(db, project, ctype, payload.values)
    except ConnectorError as exc:
        raise _fail(exc, db) from exc
    db.commit()
    return result


@router.patch("/{ctype}")
def update_connector(
    ctype: str,
    payload: ConnectorValues,
    project: Project = Depends(get_owned_project),
    _: User = Depends(get_writable_user),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    try:
        result = connector_service.update(db, project, ctype, payload.values)
    except ConnectorError as exc:
        raise _fail(exc, db) from exc
    db.commit()
    return result


@router.delete("/{ctype}")
def disconnect_connector(
    ctype: str,
    project: Project = Depends(get_owned_project),
    _: User = Depends(get_writable_user),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    try:
        result = connector_service.disconnect(db, project, ctype)
    except ConnectorError as exc:
        raise _fail(exc, db) from exc
    db.commit()
    return result
