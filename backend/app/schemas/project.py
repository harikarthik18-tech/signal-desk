from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator


def _clean_name(value: str) -> str:
    cleaned = " ".join((value or "").split())
    if not cleaned:
        raise ValueError("Project name cannot be empty.")
    return cleaned


class ProjectCreate(BaseModel):
    """A new project needs nothing but an optional name; it is refined in the welcome chat."""

    name: Optional[str] = Field(default=None, max_length=120)

    @field_validator("name")
    @classmethod
    def _name(cls, value: Optional[str]) -> Optional[str]:
        return None if value is None or not value.strip() else _clean_name(value)


class ProjectUpdate(BaseModel):
    name: Optional[str] = Field(default=None, max_length=120)
    status: Optional[Literal["active", "archived"]] = None

    @field_validator("name")
    @classmethod
    def _name(cls, value: Optional[str]) -> Optional[str]:
        return None if value is None else _clean_name(value)


class ProjectResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    status: str
    deleted_at: Optional[datetime] = None
    last_opened_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime
