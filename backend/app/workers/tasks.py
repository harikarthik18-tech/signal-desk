import asyncio
from dataclasses import dataclass
from typing import Callable, List, Optional

from celery.exceptions import MaxRetriesExceededError, Retry
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.logging import get_logger
from app.db.session import SessionLocal
from app.models.snapshot import Snapshot
from app.models.tracked_page import TrackedPage
from app.services.ai_analyzer import analyze_change_sync
from app.services.change_detector import detect_change_for_snapshot
from app.services.collector import collect_tracked_page
from app.workers.celery_app import celery_app
from app.workers.dlq import push_to_dlq
from app.workers.locks import scan_lock_manager

logger = get_logger(__name__)

# Overridable session factory so tests can bind Celery eager tasks to a test DB.
_session_factory: Callable[[], Session] = SessionLocal


def set_worker_session_factory(factory: Callable[[], Session]) -> None:
    """Override the database session factory used by worker tasks (for testing)."""
    global _session_factory
    _session_factory = factory


def reset_worker_session_factory() -> None:
    """Restore the default SessionLocal factory for worker tasks."""
    global _session_factory
    _session_factory = SessionLocal


@dataclass(frozen=True)
class EnqueueResult:
    """Outcome of attempting to enqueue a page scan."""

    page_id: int
    queued: bool
    duplicate_skipped: bool
    task_id: Optional[str] = None
    reason: Optional[str] = None


@celery_app.task(name="app.workers.tasks.dead_letter_sink")
def dead_letter_sink(payload: dict) -> dict:
    """Sink task routed to the dead-letter queue for inspection/replay."""
    return payload


@celery_app.task(
    bind=True,
    name="app.workers.tasks.scan_page_task",
    max_retries=3,
)
def scan_page_task(
    self,
    page_id: int,
    user_id: int,
    lock_token: Optional[str] = None,
) -> dict:
    """Fetch a tracked page, store a snapshot, and detect meaningful changes."""
    settings = get_settings()
    max_retries = settings.celery_max_retries
    db = _session_factory()
    retrying = False

    try:
        page = db.scalar(
            select(TrackedPage).where(
                TrackedPage.id == page_id,
                TrackedPage.user_id == user_id,
            )
        )
        if page is None:
            logger.warning(
                "Tracked page not found during scan task",
                extra={"page_id": page_id, "user_id": user_id},
            )
            return {"status": "not_found", "page_id": page_id}

        previous_snapshot = db.scalar(
            select(Snapshot)
            .where(
                Snapshot.tracked_page_id == page.id,
                Snapshot.user_id == user_id,
            )
            .order_by(Snapshot.fetched_at.desc(), Snapshot.id.desc())
        )

        outcome = asyncio.run(collect_tracked_page(db, page, settings=settings))
        change_id: Optional[int] = None
        insight_id: Optional[int] = None

        if outcome.success and outcome.snapshot is not None:
            try:
                from app.services.price_extractor import store_prices

                store_prices(db, outcome.snapshot, user_id, page.competitor_id)
            except Exception as exc:
                logger.warning(
                    "Price extraction failed during scan",
                    extra={"page_id": page.id, "error": str(exc)},
                )
            change = detect_change_for_snapshot(db, previous_snapshot, outcome.snapshot)
            if change is not None:
                change_id = change.id
                # Visual changes already carry a no_ai insight; don't overwrite via AI.
                from app.models.insight import Insight as _Insight

                existing_insight = db.scalar(
                    select(_Insight).where(_Insight.change_id == change.id)
                )
                if existing_insight is not None:
                    insight_id = existing_insight.id
                else:
                    insight = analyze_change_sync(db, change, settings=settings)
                    insight_id = insight.id

        return {
            "status": outcome.status,
            "page_id": page.id,
            "snapshot_id": outcome.snapshot.id if outcome.snapshot else None,
            "change_id": change_id,
            "insight_id": insight_id,
            "warning": outcome.warning,
        }
    except Retry:
        retrying = True
        raise
    except Exception as exc:
        current_retries = getattr(self.request, "retries", 0) or 0
        countdown = settings.celery_retry_backoff_seconds * (2**current_retries)

        if current_retries < max_retries:
            try:
                retrying = True
                raise self.retry(
                    exc=exc,
                    countdown=countdown,
                    max_retries=max_retries,
                )
            except MaxRetriesExceededError:
                retrying = False

        push_to_dlq(
            db,
            task_id=str(getattr(self.request, "id", None) or f"local-{page_id}"),
            task_name=self.name,
            error_message=str(exc) or exc.__class__.__name__,
            retries=current_retries,
            user_id=user_id,
            tracked_page_id=page_id,
            payload={"page_id": page_id, "user_id": user_id},
        )
        try:
            if not celery_app.conf.task_always_eager:
                dead_letter_sink.apply_async(
                    args=[{"page_id": page_id, "user_id": user_id, "error": str(exc)}],
                    queue=settings.dlq_queue_name,
                )
        except Exception:
            pass
        raise
    finally:
        db.close()
        if not retrying and lock_token:
            scan_lock_manager.release_page_lock(page_id, lock_token)


def enqueue_page_scan(page_id: int, user_id: int) -> EnqueueResult:
    """Acquire duplicate-scan lock and enqueue `scan_page_task` onto Celery."""
    lock_token = scan_lock_manager.acquire_page_lock(page_id)
    if lock_token is None:
        return EnqueueResult(
            page_id=page_id,
            queued=False,
            duplicate_skipped=True,
            reason="A scan for this page is already in progress.",
        )

    try:
        async_result = scan_page_task.apply_async(
            args=[page_id, user_id, lock_token],
            queue="signaldesk.scans",
        )
        return EnqueueResult(
            page_id=page_id,
            queued=True,
            duplicate_skipped=False,
            task_id=str(async_result.id),
        )
    except Exception as exc:
        scan_lock_manager.release_page_lock(page_id, lock_token)
        raise exc


def dispatch_weekly_scans(db: Optional[Session] = None) -> List[EnqueueResult]:
    """Enqueue scans for all active tracked pages across users."""
    owns_db = db is None
    session = db or _session_factory()
    results: List[EnqueueResult] = []
    try:
        pages = session.scalars(
            select(TrackedPage).where(TrackedPage.is_active.is_(True))
        ).all()
        for page in pages:
            try:
                results.append(enqueue_page_scan(page.id, page.user_id))
            except Exception as exc:
                logger.error(
                    "Failed to enqueue scheduled scan",
                    extra={"page_id": page.id, "error": str(exc)},
                )
                results.append(
                    EnqueueResult(
                        page_id=page.id,
                        queued=False,
                        duplicate_skipped=False,
                        reason=str(exc),
                    )
                )
        return results
    finally:
        if owns_db:
            session.close()


@celery_app.task(name="app.workers.tasks.archive_old_snapshots_task")
def archive_old_snapshots_task() -> dict:
    """Weekly archival of old snapshots to object storage (Celery beat).

    Idempotent: only snapshots without a storage_key are candidates, so
    re-running the task archives nothing new.
    """
    from app.services.object_storage import archive_old_snapshots

    db = _session_factory()
    try:
        archived = archive_old_snapshots(db)
        logger.info(
            "Snapshot archival task completed",
            extra={"archived": archived},
        )
        return {"status": "ok", "archived": archived}
    finally:
        db.close()


@celery_app.task(name="app.workers.tasks.send_weekly_digests_task")
def send_weekly_digests_task() -> dict:
    """Weekly alert digest for users with digest enabled (failures isolated per user)."""
    from app.models.user import User
    from app.services.digest import send_digest

    db = _session_factory()
    try:
        users = db.scalars(
            select(User).where(
                User.alert_digest_enabled.is_(True),
                User.is_active.is_(True),
            )
        ).all()
        sent = 0
        failed = 0
        for user in users:
            try:
                result = send_digest(db, user)
                if result.get("sent_via"):
                    sent += 1
                else:
                    failed += 1
            except Exception as exc:
                failed += 1
                logger.error(
                    "Weekly digest failed for user",
                    extra={"user_id": user.id, "error": str(exc)},
                )
        return {"status": "ok", "sent": sent, "failed": failed, "total": len(users)}
    finally:
        db.close()


@celery_app.task(name="app.workers.tasks.enqueue_weekly_scans_task")
def enqueue_weekly_scans_task() -> dict:
    """Celery wrapper invoked by the single APScheduler process."""
    results = dispatch_weekly_scans()
    return {
        "total": len(results),
        "queued": sum(1 for r in results if r.queued),
        "duplicate_skipped": sum(1 for r in results if r.duplicate_skipped),
    }
