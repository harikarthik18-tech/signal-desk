from datetime import datetime
from typing import Optional

from pydantic import BaseModel, ConfigDict


class InsightResponse(BaseModel):
    """AI insight paired with its underlying before/after diff for fallback visibility."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    change_id: int
    tracked_page_id: Optional[int] = None
    page_url: Optional[str] = None
    competitor_name: Optional[str] = None
    summary: Optional[str] = None
    category: Optional[str] = None
    importance: Optional[str] = None
    evidence_quote: Optional[str] = None
    is_verified: bool
    analysis_status: str
    model_used: Optional[str] = None
    diff_text: Optional[str] = None
    added_text: Optional[str] = None
    removed_text: Optional[str] = None
    screenshot_url: Optional[str] = None
    created_at: datetime
