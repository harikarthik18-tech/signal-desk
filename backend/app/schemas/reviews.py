from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, model_validator


class ReviewDecisionRequest(BaseModel):
    """Founder decision payload for an AI insight."""

    decision: Literal["approved", "edited", "rejected"]
    edited_summary: Optional[str] = Field(default=None, max_length=4000)
    notes: Optional[str] = Field(default=None, max_length=2000)

    @model_validator(mode="after")
    def validate_edited_summary(self) -> "ReviewDecisionRequest":
        if self.decision == "edited":
            if not self.edited_summary or not self.edited_summary.strip():
                raise ValueError("edited_summary is required when decision is 'edited'.")
            self.edited_summary = self.edited_summary.strip()
        return self


class ReviewQueueItemResponse(BaseModel):
    """Combined review, insight, change diff, and source page metadata."""

    model_config = ConfigDict(from_attributes=True)

    review_id: int
    insight_id: int
    change_id: int
    competitor_id: int
    competitor_name: str
    tracked_page_id: int
    source_url: str
    page_type: str
    before_text: Optional[str] = None
    after_text: Optional[str] = None
    diff_text: str
    summary: Optional[str] = None
    category: Optional[str] = None
    importance: Optional[str] = None
    evidence_quote: Optional[str] = None
    is_verified: bool
    analysis_status: str
    model_used: Optional[str] = None
    decision: str
    edited_summary: Optional[str] = None
    original_ai_text: Optional[str] = None
    reviewer_id: Optional[int] = None
    reviewer_name: Optional[str] = None
    notes: Optional[str] = None
    reviewed_at: Optional[datetime] = None
    detected_at: datetime
    screenshot_url: Optional[str] = None
