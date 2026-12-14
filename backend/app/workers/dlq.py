from datetime import datetime, timezone
import json
from typing import Any, Dict, Optional

import redis
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.logging import get_logger
from app.models.dead_letter_job import DeadLetterJob

logger = get_logger(__name__)


def push_to_dlq(
    db: Session,
    *,
    task_id: str,
    task_name: str,
    error_message: str,
    retries: int,
    user_id: Optional[int] = None,
    tracked_page_id: Optional[int] = None,
    payload: Optional[Dict[str, Any]] = None,
    redis_url: Optional[str] = None,
) -> DeadLetterJob:
    """Persist a failed job into PostgreSQL and push a mirror entry to Redis DLQ."""
    settings = get_settings()
    existing = db.scalar(
        select(DeadLetterJob).where(
            DeadLetterJob.task_id == task_id,
            DeadLetterJob.queue_name == settings.dlq_queue_name,
        )
    )
    if existing is not None:
        return existing

    dlq_entry = DeadLetterJob(
        user_id=user_id,
        tracked_page_id=tracked_page_id,
        task_id=task_id,
        task_name=task_name,
        queue_name=settings.dlq_queue_name,
        error_message=error_message[:4000],
        retries=retries,
        payload=payload or {},
        failed_at=datetime.now(timezone.utc),
    )
    db.add(dlq_entry)
    db.commit()
    db.refresh(dlq_entry)

    target_redis_url = redis_url or settings.redis_url
    try:
        client = redis.Redis.from_url(
            target_redis_url,
            socket_connect_timeout=1.0,
            socket_timeout=1.0,
            decode_responses=True,
        )
        client.rpush(
            settings.dlq_redis_list_key,
            json.dumps(
                {
                    "id": dlq_entry.id,
                    "task_id": task_id,
                    "task_name": task_name,
                    "user_id": user_id,
                    "tracked_page_id": tracked_page_id,
                    "error_message": error_message[:1000],
                    "retries": retries,
                    "failed_at": dlq_entry.failed_at.isoformat(),
                }
            ),
        )
        client.close()
    except Exception as exc:
        logger.warning(
            "Redis unavailable while mirroring DLQ entry; persisted in database",
            extra={"dlq_id": dlq_entry.id, "error": str(exc)},
        )

    logger.error(
        "Job moved to dead-letter queue",
        extra={
            "dlq_id": dlq_entry.id,
            "task_id": task_id,
            "task_name": task_name,
            "tracked_page_id": tracked_page_id,
            "retries": retries,
        },
    )
    return dlq_entry
