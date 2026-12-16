"""Langfuse LLM observability: one trace + generation per AI call (fire-and-forget)."""

import asyncio
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, Optional

import httpx

from app.core.config import Settings, get_settings
from app.core.logging import get_logger
from app.services.pii_guard import guard_text

logger = get_logger(__name__)
_pending: set = set()


def is_enabled(settings: Optional[Settings] = None) -> bool:
    cfg = settings or get_settings()
    return bool(cfg.langfuse_public_key.strip() and cfg.langfuse_secret_key.strip())


def build_batch(
    *, name: str, model: str, system_prompt: str, user_prompt: str, output: Optional[str],
    started: datetime, ended: datetime, metadata: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    trace_id = str(uuid.uuid4())
    now = ended.isoformat()
    safe_sys = guard_text(system_prompt[:4000], surface="langfuse", allow_block=False).sanitized_text
    safe_user = guard_text(user_prompt[:8000], surface="langfuse", allow_block=False).sanitized_text
    safe_out = guard_text((output or "")[:8000], surface="langfuse", allow_block=False).sanitized_text
    return {
        "batch": [
            {"id": str(uuid.uuid4()), "type": "trace-create", "timestamp": now,
             "body": {"id": trace_id, "name": name, "metadata": metadata or {}}},
            {"id": str(uuid.uuid4()), "type": "generation-create", "timestamp": now,
             "body": {
                 "id": str(uuid.uuid4()), "traceId": trace_id, "name": name, "model": model,
                 "input": [{"role": "system", "content": safe_sys},
                           {"role": "user", "content": safe_user}],
                 "output": safe_out,
                 "startTime": started.isoformat(), "endTime": now,
                 "level": "DEFAULT" if output else "ERROR",
                 "metadata": metadata or {},
             }},
        ]
    }


async def _send(batch: Dict[str, Any], cfg: Settings) -> None:
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            await client.post(
                f"{cfg.langfuse_host.rstrip('/')}/api/public/ingestion",
                json=batch,
                auth=(cfg.langfuse_public_key.strip(), cfg.langfuse_secret_key.strip()),
            )
    except Exception as exc:
        logger.warning("Langfuse ingestion failed", extra={"error": str(exc)})


def record_generation(**kwargs: Any) -> None:
    """Queue a generation record without slowing the request down."""
    cfg = get_settings()
    if not is_enabled(cfg):
        return
    batch = build_batch(**kwargs)
    try:
        task = asyncio.get_running_loop().create_task(_send(batch, cfg))
        _pending.add(task)
        task.add_done_callback(_pending.discard)
    except RuntimeError:
        pass


def now() -> datetime:
    return datetime.now(timezone.utc)
