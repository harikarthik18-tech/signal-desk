"""Startup projects: a founder can own several, each fully isolated.

Delete is soft: a deleted project can be restored for PROJECT_RESTORE_DAYS
days, after which it is no longer listed or restorable.
"""

from datetime import datetime, timedelta, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_writable_user
from app.db.session import get_db
from app.models.project import Project
from app.models.user import User
from app.schemas.project import ProjectCreate, ProjectResponse, ProjectUpdate
from app.services import profile as profile_service

router = APIRouter(prefix="/api/projects", tags=["projects"])

PROJECT_RESTORE_DAYS = 30
DEFAULT_PROJECT_NAME = "Untitled project"


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _aware(value: Optional[datetime]) -> Optional[datetime]:
    """MySQL/TiDB return naive datetimes; they are stored in UTC."""
    if value is None:
        return None
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def _restorable(project: Project) -> bool:
    deleted = _aware(project.deleted_at)
    return deleted is not None and _now() - deleted <= timedelta(days=PROJECT_RESTORE_DAYS)


def _get_owned(db: Session, user: User, project_id: int, *, allow_deleted: bool = False) -> Project:
    project = db.scalar(select(Project).where(Project.id == project_id, Project.user_id == user.id))
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")
    if project.deleted_at is not None and not allow_deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")
    return project


def _sort_key(project: Project):
    opened = _aware(project.last_opened_at) or datetime.min.replace(tzinfo=timezone.utc)
    created = _aware(project.created_at) or datetime.min.replace(tzinfo=timezone.utc)
    return (opened, created, project.id)


@router.get("", response_model=List[ProjectResponse])
def list_projects(
    deleted: bool = Query(default=False, description="List recently deleted (restorable) projects instead."),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> List[ProjectResponse]:
    """Projects, most recently opened first. ``deleted=true`` lists the restorable bin."""
    rows = db.scalars(select(Project).where(Project.user_id == current_user.id)).all()
    if deleted:
        picked = [p for p in rows if _restorable(p)]
    else:
        picked = [p for p in rows if p.deleted_at is None]
    picked.sort(key=_sort_key, reverse=True)
    return [ProjectResponse.model_validate(p) for p in picked]


@router.post("", response_model=ProjectResponse, status_code=status.HTTP_201_CREATED)
def create_project(
    payload: ProjectCreate,
    current_user: User = Depends(get_writable_user),
    db: Session = Depends(get_db),
) -> ProjectResponse:
    project = Project(
        user_id=current_user.id,
        name=payload.name or DEFAULT_PROJECT_NAME,
        status="active",
        last_opened_at=_now(),
    )
    db.add(project)
    db.commit()
    db.refresh(project)
    return ProjectResponse.model_validate(project)


@router.get("/{project_id}", response_model=ProjectResponse)
def get_project(
    project_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ProjectResponse:
    return ProjectResponse.model_validate(_get_owned(db, current_user, project_id))


@router.patch("/{project_id}", response_model=ProjectResponse)
def update_project(
    project_id: int,
    payload: ProjectUpdate,
    current_user: User = Depends(get_writable_user),
    db: Session = Depends(get_db),
) -> ProjectResponse:
    """Inline rename, archive or unarchive."""
    project = _get_owned(db, current_user, project_id)
    if payload.name is not None:
        project.name = payload.name
    if payload.status is not None:
        project.status = payload.status
    db.commit()
    db.refresh(project)
    return ProjectResponse.model_validate(project)


@router.post("/{project_id}/open", response_model=ProjectResponse)
def open_project(
    project_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ProjectResponse:
    """Remember the last-used project so it reopens after login (no-op for the demo)."""
    project = _get_owned(db, current_user, project_id)
    if not current_user.is_demo:
        project.last_opened_at = _now()
        db.commit()
        db.refresh(project)
    return ProjectResponse.model_validate(project)


@router.delete("/{project_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_project(
    project_id: int,
    current_user: User = Depends(get_writable_user),
    db: Session = Depends(get_db),
) -> Response:
    project = _get_owned(db, current_user, project_id)
    project.deleted_at = _now()
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{project_id}/restore", response_model=ProjectResponse)
def restore_project(
    project_id: int,
    current_user: User = Depends(get_writable_user),
    db: Session = Depends(get_db),
) -> ProjectResponse:
    project = _get_owned(db, current_user, project_id, allow_deleted=True)
    if project.deleted_at is None:
        return ProjectResponse.model_validate(project)
    if not _restorable(project):
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail=f"Projects can only be restored within {PROJECT_RESTORE_DAYS} days of deletion.",
        )
    project.deleted_at = None
    db.commit()
    db.refresh(project)
    return ProjectResponse.model_validate(project)


@router.post("/{project_id}/duplicate", response_model=ProjectResponse, status_code=status.HTTP_201_CREATED)
def duplicate_project(
    project_id: int,
    current_user: User = Depends(get_writable_user),
    db: Session = Depends(get_db),
) -> ProjectResponse:
    """"Same team, new idea": a fresh project that keeps the team and founder
    fields (team size, role, name on reports, market) but not the idea or results.
    """
    source = _get_owned(db, current_user, project_id)
    copy = Project(
        user_id=current_user.id,
        name=f"{source.name} (copy)"[:120],
        status="active",
        last_opened_at=_now(),
    )
    db.add(copy)
    db.flush()
    for entry in profile_service.get_profile(db, source.id):
        if entry["field"] in profile_service.TEAM_FIELDS and entry["value"] not in (None, "", []):
            profile_service.set_field(
                db, copy, entry["field"], entry["value"], source=entry["source"] or "edited",
                confidence=entry["confidence"] or 1.0,
            )
    db.commit()
    db.refresh(copy)
    return ProjectResponse.model_validate(copy)
