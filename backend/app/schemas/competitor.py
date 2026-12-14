from datetime import datetime
from typing import List, Optional

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.tracked_page import TrackedPageResponse


class CompetitorCreate(BaseModel):
    """Payload to create a competitor."""

    name: str = Field(min_length=1, max_length=255)
    domain: Optional[str] = Field(default=None, max_length=255)
    description: Optional[str] = None


class CompetitorUpdate(BaseModel):
    """Payload to update a competitor."""

    name: Optional[str] = Field(default=None, min_length=1, max_length=255)
    domain: Optional[str] = Field(default=None, max_length=255)
    description: Optional[str] = None


class CompetitorResponse(BaseModel):
    """Serialized competitor with its tracked pages."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    domain: Optional[str] = None
    description: Optional[str] = None
    created_at: datetime
    updated_at: datetime
    tracked_pages: List[TrackedPageResponse] = Field(default_factory=list)
