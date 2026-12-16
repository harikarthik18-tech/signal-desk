from datetime import datetime
from typing import List, Optional

from pydantic import BaseModel


class PricePointResponse(BaseModel):
    captured_at: Optional[datetime] = None
    amount: float
    context: Optional[str] = None


class PriceSeriesResponse(BaseModel):
    label: str
    currency: str
    points: List[PricePointResponse] = []


class PriceHistoryResponse(BaseModel):
    competitor_id: int
    series: List[PriceSeriesResponse] = []
