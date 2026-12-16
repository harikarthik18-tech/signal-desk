from datetime import datetime
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field


class ChatRequest(BaseModel):
    """Research chat question payload."""

    question: str = Field(min_length=2, max_length=1000)


class ChatSourceResponse(BaseModel):
    """Source citation linking back to stored competitor data."""

    id: str
    source_type: str
    competitor_name: str
    source_url: str
    title: str
    snippet: str
    date: datetime
    score: float


class ChatResponse(BaseModel):
    """Grounded research chat answer."""

    answer: str
    found: bool
    search_backend: str
    sources: List[ChatSourceResponse]
    pii_guardrail: Optional[Dict[str, Any]] = None
