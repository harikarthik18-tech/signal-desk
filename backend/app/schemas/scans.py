from datetime import datetime
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, ConfigDict


class PageScanItem(BaseModel):
    """Per-page enqueue result in a scan request."""

    page_id: int
    queued: bool
    duplicate_skipped: bool
    task_id: Optional[str] = None
    reason: Optional[str] = None


class ScanDispatchResponse(BaseModel):
    """Summary of a manual scan-now dispatch."""

    total_pages: int
    queued_count: int
    skipped_duplicate_count: int
    results: List[PageScanItem]


class ChangeResponse(BaseModel):
    """Detected meaningful change between two snapshots."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    tracked_page_id: int
    previous_snapshot_id: Optional[int] = None
    current_snapshot_id: int
    diff_text: str
    added_text: Optional[str] = None
    removed_text: Optional[str] = None
    status: str
    detected_at: datetime
    screenshot_url: Optional[str] = None


class DeadLetterJobResponse(BaseModel):
    """Dead-lettered job record."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    tracked_page_id: Optional[int] = None
    task_id: str
    task_name: str
    queue_name: str
    error_message: str
    retries: int
    payload: Optional[Dict[str, Any]] = None
    failed_at: datetime
