from datetime import datetime
from typing import Optional

from pydantic import BaseModel, ConfigDict, Field


class GenerateReportRequest(BaseModel):
    """Payload to generate a PDF report from approved findings."""

    title: Optional[str] = Field(default=None, max_length=255)
    competitor_id: Optional[int] = None


class ReportResponse(BaseModel):
    """Serialized report metadata."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    status: str
    finding_count: int
    created_at: datetime
