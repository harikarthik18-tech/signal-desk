from typing import Dict, List, Optional

from pydantic import BaseModel


class AlertPreferencesUpdate(BaseModel):
    alert_webhook_url: Optional[str] = None
    alert_digest_enabled: Optional[bool] = None


class AlertPreferencesResponse(BaseModel):
    alert_webhook_url: Optional[str] = None
    alert_digest_enabled: bool = False


class DigestItemResponse(BaseModel):
    competitor_name: Optional[str] = None
    category: Optional[str] = None
    summary: Optional[str] = None
    importance: Optional[str] = None
    source_url: Optional[str] = None
    detected_at: Optional[str] = None


class DigestPreviewResponse(BaseModel):
    user_email: str
    generated_at: str
    high_importance: List[DigestItemResponse] = []
    counts: Dict[str, int] = {}
    total_high: int = 0


class SendDigestResponse(BaseModel):
    sent_via: List[str] = []
    skipped_reason: Optional[str] = None
    errors: List[str] = []
