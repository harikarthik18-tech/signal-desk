from datetime import datetime
from typing import Optional

from pydantic import BaseModel, ConfigDict


class SnapshotSummary(BaseModel):
    """Snapshot metadata without full text body."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    tracked_page_id: int
    content_hash: str
    http_status: Optional[int] = None
    fetch_method: str
    fetched_at: datetime


class SnapshotDetail(SnapshotSummary):
    """Full snapshot including extracted clean text."""

    content_text: str


class CollectPageResponse(BaseModel):
    """Response returned when collecting a tracked page."""

    page_id: int
    url: str
    success: bool
    status: str
    warning: Optional[str] = None
    kept_previous_snapshot: bool
    snapshot: Optional[SnapshotDetail] = None
