from datetime import datetime
from typing import Optional

from pydantic import AnyHttpUrl, BaseModel, ConfigDict, Field, field_validator


class TrackedPageCreate(BaseModel):
    """Payload to add a tracked URL under a competitor."""

    url: AnyHttpUrl
    page_type: str = Field(default="general", min_length=1, max_length=64)
    is_active: bool = True

    @field_validator("page_type")
    @classmethod
    def normalize_page_type(cls, value: str) -> str:
        return value.strip().lower()


class TrackedPageUpdate(BaseModel):
    """Payload to update an existing tracked page."""

    url: Optional[AnyHttpUrl] = None
    page_type: Optional[str] = Field(default=None, min_length=1, max_length=64)
    is_active: Optional[bool] = None

    @field_validator("page_type")
    @classmethod
    def normalize_page_type(cls, value: Optional[str]) -> Optional[str]:
        return value.strip().lower() if value is not None else None


class TrackedPageResponse(BaseModel):
    """Serialized tracked page returned by the API."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    competitor_id: int
    url: str
    page_type: str
    is_active: bool
    last_status: Optional[str] = None
    last_warning: Optional[str] = None
    last_checked_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime
