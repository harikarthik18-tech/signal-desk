""""What I know": the editable, versioned startup profile of one project."""

from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_owned_project, get_writable_user
from app.db.session import get_db
from app.models.project import Project
from app.models.user import User
from app.services import intake as intake_service
from app.services import profile as profile_service
from app.services.profile import ProfileError

router = APIRouter(prefix="/api/projects/{project_id}/profile", tags=["profile"])


class ProfilePatch(BaseModel):
    """Inline edits: {field: value}. An empty value clears the field."""

    values: Dict[str, Any] = Field(min_length=1)


class RevertRequest(BaseModel):
    field: str = Field(min_length=1, max_length=40)
    version: int = Field(ge=1)


@router.get("")
def read_profile(
    project: Project = Depends(get_owned_project),
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> List[Dict[str, Any]]:
    return profile_service.get_profile(db, project.id)


@router.patch("")
async def edit_profile(
    payload: ProfilePatch,
    project: Project = Depends(get_owned_project),
    _: User = Depends(get_writable_user),
    db: Session = Depends(get_db),
) -> List[Dict[str, Any]]:
    prev_entries = dict(profile_service._latest_entries(db, project.id))  # noqa: SLF001
    try:
        for field, value in payload.values.items():
            profile_service.set_field(db, project, field, value, source="edited")
        await intake_service.sync_dependent_fields(
            db,
            project,
            edited_values=payload.values,
            prev_entries=prev_entries,
        )
        intake_service.sync_intake_memory(db, project)
    except ProfileError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    name = profile_service.current_values(db, project.id).get("startup_name")
    if "startup_name" in payload.values and name:
        project.name = str(name)[:120]
    db.commit()
    return profile_service.get_profile(db, project.id)


@router.get("/history")
def profile_history(
    field: Optional[str] = Query(default=None, max_length=40),
    project: Project = Depends(get_owned_project),
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> List[Dict[str, Any]]:
    try:
        return profile_service.history(db, project.id, field)
    except ProfileError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc


@router.post("/revert")
def revert_field(
    payload: RevertRequest,
    project: Project = Depends(get_owned_project),
    _: User = Depends(get_writable_user),
    db: Session = Depends(get_db),
) -> List[Dict[str, Any]]:
    try:
        profile_service.revert(db, project, payload.field, payload.version)
    except ProfileError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    if payload.field == "startup_name":
        name = profile_service.current_values(db, project.id).get("startup_name")
        if name:
            project.name = str(name)[:120]
    intake_service.sync_intake_memory(db, project)
    db.commit()
    return profile_service.get_profile(db, project.id)
