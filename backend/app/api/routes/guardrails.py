"""PII detection & guardrail inspection routes."""

from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from app.api.deps import get_current_user
from app.core.config import Settings, get_settings
from app.models.user import User
from app.services.pii_guard import (
    ALL_ENTITY_TYPES,
    ENTITY_LABELS,
    resolve_mode,
    scan_pii,
)

router = APIRouter(tags=["guardrails"])


class GuardrailScanRequest(BaseModel):
    text: str = Field(default="", max_length=50000)
    mode: Optional[str] = Field(default=None, pattern="^(redact|block|warn)$")


@router.get("/api/guardrails/status")
def guardrails_status(current_user: User = Depends(get_current_user)) -> Dict[str, Any]:
    """Return active PII guardrail policy and supported entity types."""
    cfg = get_settings()
    raw_entities = (cfg.pii_guardrails_entities or "").strip()
    active_set = (
        {e.strip().lower() for e in raw_entities.split(",") if e.strip()}
        if raw_entities
        else set(ALL_ENTITY_TYPES)
    )
    return {
        "enabled": bool(cfg.pii_guardrails_enabled),
        "mode": resolve_mode(cfg),
        "redact_ai_outputs": bool(cfg.pii_redact_ai_outputs),
        "supported_entities": [
            {
                "id": entity_id,
                "label": ENTITY_LABELS[entity_id],
                "enabled": entity_id in active_set,
            }
            for entity_id in ALL_ENTITY_TYPES
        ],
    }


@router.post("/api/guardrails/scan")
def scan_text_for_pii(
    payload: GuardrailScanRequest,
    current_user: User = Depends(get_current_user),
) -> Dict[str, Any]:
    """Scan text for PII and return masked previews plus sanitized output."""
    base_cfg = get_settings()
    cfg = (
        Settings(
            database_url=base_cfg.database_url,
            pii_guardrails_enabled=True,
            pii_guardrails_mode=payload.mode,
            pii_guardrails_entities=base_cfg.pii_guardrails_entities,
        )
        if payload.mode
        else base_cfg
    )
    result = scan_pii(payload.text, settings=cfg)
    sanitized = payload.text if result.mode == "warn" else result.sanitized_text
    findings: List[Dict[str, str]] = [
        {
            "entity_type": m.entity_type,
            "label": ENTITY_LABELS.get(m.entity_type, m.entity_type),
            "preview": m.masked_preview,
        }
        for m in result.matches[:25]
    ]
    return {
        "has_pii": result.has_pii,
        "action": result.action,
        "mode": result.mode,
        "total": sum(result.entity_counts.values()),
        "entity_counts": result.entity_counts,
        "findings": findings,
        "sanitized_text": sanitized,
        "summary": result.to_summary(),
    }
