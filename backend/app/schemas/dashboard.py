from datetime import datetime
from typing import List, Optional

from pydantic import BaseModel


class DashboardCounts(BaseModel):
    competitors_count: int
    tracked_pages_count: int
    changes_count: int
    pending_reviews_count: int
    approved_count: int
    warnings_count: int


class DashboardRecentChange(BaseModel):
    change_id: int
    insight_id: Optional[int] = None
    competitor_name: str
    source_url: str
    summary: Optional[str] = None
    category: Optional[str] = None
    importance: Optional[str] = None
    analysis_status: Optional[str] = None
    is_verified: bool = False
    decision: str = "pending"
    detected_at: datetime


class DashboardWarning(BaseModel):
    page_id: int
    competitor_id: int
    competitor_name: str
    url: str
    last_status: str
    last_warning: Optional[str] = None
    last_checked_at: Optional[datetime] = None


class DashboardActivityPoint(BaseModel):
    date: str
    changes: int
    snapshots: int


class DashboardResponse(BaseModel):
    counts: DashboardCounts
    recent_changes: List[DashboardRecentChange]
    warnings: List[DashboardWarning]
    activity: List[DashboardActivityPoint]
