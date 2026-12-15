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


class RequeueDuplicateError(RuntimeError):
    """Raised when a DLQ entry cannot be requeued because a scan is already running."""


class RequeueNotFoundError(LookupError):
    """Raised when no DLQ entry exists for the user (missing, cross-user, or already requeued)."""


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


def _remove_from_redis_dlq(dlq_entry: DeadLetterJob, redis_url: Optional[str] = None) -> None:
    """Best-effort removal of the Redis mirror entry for a DLQ row."""
    settings = get_settings()
    try:
        client = redis.Redis.from_url(
            redis_url or settings.redis_url,
            socket_connect_timeout=1.0,
            socket_timeout=1.0,
            decode_responses=True,
        )
        try:
            # Mirror entries embed the DB id; remove all exact matches by
            # scanning the list (DLQ lists are small / operator-inspected).
            for raw in client.lrange(settings.dlq_redis_list_key, 0, -1):
                try:
                    item = json.loads(raw)
                except (TypeError, ValueError):
                    continue
                if item.get("id") == dlq_entry.id or item.get("task_id") == dlq_entry.task_id:
                    client.lrem(settings.dlq_redis_list_key, 0, raw)
        finally:
            client.close()
    except Exception as exc:  # Redis is only a mirror; the DB row is authoritative.
        logger.warning(
            "Redis unavailable while removing DLQ mirror entry",
            extra={"dlq_id": dlq_entry.id, "error": str(exc)},
        )


def find_dead_letter_job(
    db: Session, *, user_id: int, job_id: Any
) -> Optional[DeadLetterJob]:
    """Find a DLQ entry owned by ``user_id`` by DB id or by task_id."""
    entry: Optional[DeadLetterJob] = None
    try:
        numeric_id = int(str(job_id))
    except (TypeError, ValueError):
        numeric_id = None
    if numeric_id is not None:
        entry = db.scalar(
            select(DeadLetterJob).where(
                DeadLetterJob.id == numeric_id,
                DeadLetterJob.user_id == user_id,
            )
        )
    if entry is None:
        entry = db.scalar(
            select(DeadLetterJob)
            .where(
                DeadLetterJob.task_id == str(job_id),
                DeadLetterJob.user_id == user_id,
            )
            .order_by(DeadLetterJob.id.desc())
        )
    return entry


def requeue_dead_letter_job(
    db: Session,
    *,
    user_id: int,
    job_id: Any,
    redis_url: Optional[str] = None,
):
    """Re-enqueue a dead-lettered scan and remove its DLQ entry.

    Returns the enqueue result from ``enqueue_page_scan``. Raises
    :class:`RequeueNotFoundError` when the entry does not exist for this
    user (including already-requeued entries, which are deleted) and
    :class:`RequeueDuplicateError` when a scan for the page is already
    in progress (in which case the DLQ entry is retained for a later retry).
    """
    # Late import: app.workers.tasks imports this module (push_to_dlq).
    from app.models.tracked_page import TrackedPage
    from app.workers.tasks import enqueue_page_scan

    entry = find_dead_letter_job(db, user_id=user_id, job_id=job_id)
    if entry is None:
        raise RequeueNotFoundError("Dead-letter job not found.")

    page_id = entry.tracked_page_id
    if page_id is None:
        raise RequeueDuplicateError(
            "Dead-letter job has no tracked page to requeue."
        )
    page = db.scalar(
        select(TrackedPage).where(
            TrackedPage.id == page_id,
            TrackedPage.user_id == user_id,
        )
    )
    if page is None:
        raise RequeueNotFoundError("Tracked page for dead-letter job not found.")

    # Prefer payload fields when present (they carry page_id/user_id at
    # failure time), falling back to the denormalised columns.
    payload = entry.payload or {}
    enqueue_page_id = int(payload.get("page_id") or page_id)
    enqueue_user_id = int(payload.get("user_id") or user_id)

    result = enqueue_page_scan(enqueue_page_id, enqueue_user_id)
    if getattr(result, "duplicate_skipped", False):
        raise RequeueDuplicateError(
            result.reason or "A scan for this page is already in progress."
        )
    if not getattr(result, "queued", False):
        raise RequeueDuplicateError(result.reason or "Scan could not be queued.")

    # Successfully queued: remove the DLQ entry so a second requeue
    # attempt cleanly reports not-found instead of double-dispatching.
    _remove_from_redis_dlq(entry, redis_url=redis_url)
    db.delete(entry)
    db.commit()
    logger.info(
        "Dead-letter job requeued",
        extra={
            "dlq_id": entry.id,
            "task_id": entry.task_id,
            "page_id": enqueue_page_id,
            "user_id": enqueue_user_id,
            "new_task_id": getattr(result, "task_id", None),
        },
    )
    return result
