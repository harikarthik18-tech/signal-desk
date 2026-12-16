import threading
import uuid
from typing import Optional, Tuple

import redis
from apscheduler.schedulers.blocking import BlockingScheduler
from apscheduler.triggers.cron import CronTrigger

from app.core.config import get_settings
from app.core.logging import configure_logging, get_logger
from app.workers.locks import _RELEASE_LUA
from app.workers.tasks import dispatch_weekly_scans

logger = get_logger("signaldesk.scheduler")

SCHEDULER_LOCK_KEY = "signaldesk:scheduler:weekly_scan_lock"
SCHEDULER_LOCK_TTL_SECONDS = 3600

# In-process fallback guard, used when Redis is unavailable (fail-open:
# a lone scheduler process still dispatches, matching previous behaviour
# where APScheduler's max_instances=1 was the only guard).
_local_lock = threading.Lock()
_local_tokens: set = set()


def _get_redis_client() -> Optional[redis.Redis]:
    settings = get_settings()
    try:
        client = redis.Redis.from_url(
            settings.redis_url,
            socket_connect_timeout=1.0,
            socket_timeout=1.0,
            decode_responses=True,
        )
        client.ping()
        return client
    except Exception:
        return None


def acquire_scheduler_lock() -> Tuple[bool, Optional[str]]:
    """Try to become the single weekly-scan dispatcher.

    Returns ``(acquired, token)``. Uses Redis ``SET NX EX`` with a random
    token (token-safe release via the same Lua pattern as
    :mod:`app.workers.locks`) so only one scheduler instance dispatches
    a given weekly batch; other instances skip silently.

    Fail-open: if Redis is unreachable the lock is treated as acquired
    via the in-process guard, preserving the previous single-process
    behaviour instead of dropping scheduled scans during a Redis outage.
    """
    token = str(uuid.uuid4())
    client = _get_redis_client()
    if client is not None:
        try:
            acquired = client.set(
                SCHEDULER_LOCK_KEY,
                token,
                nx=True,
                ex=SCHEDULER_LOCK_TTL_SECONDS,
            )
            return bool(acquired), token if acquired else None
        except Exception as exc:
            logger.warning(
                "Redis scheduler lock failed; falling back to in-process lock",
                extra={"error": str(exc)},
            )
        finally:
            client.close()

    # Redis down / error: fail open to in-process behaviour.
    if _local_lock.acquire(blocking=False):
        _local_tokens.add(token)
        return True, token
    return False, None


def release_scheduler_lock(token: Optional[str]) -> bool:
    """Release the scheduler lock only if ``token`` is the holder."""
    if not token:
        return False
    if token in _local_tokens:
        _local_tokens.discard(token)
        try:
            _local_lock.release()
            return True
        except RuntimeError:
            return False
    client = _get_redis_client()
    if client is not None:
        try:
            released = client.eval(_RELEASE_LUA, 1, SCHEDULER_LOCK_KEY, token)
            return bool(released)
        except Exception as exc:
            logger.warning(
                "Redis scheduler lock release failed",
                extra={"error": str(exc)},
            )
        finally:
            client.close()
    return False


def run_weekly_scan_job() -> None:
    """Execute the weekly scan dispatch job under the single-instance lock."""
    acquired, token = acquire_scheduler_lock()
    if not acquired:
        logger.info(
            "Weekly scan dispatch skipped: another scheduler instance holds the lock",
            extra={"lock_key": SCHEDULER_LOCK_KEY},
        )
        return
    try:
        results = dispatch_weekly_scans()
        queued = sum(1 for item in results if item.queued)
        skipped = sum(1 for item in results if item.duplicate_skipped)
        logger.info(
            "Weekly scan batch dispatched",
            extra={"total": len(results), "queued": queued, "duplicate_skipped": skipped},
        )
    finally:
        release_scheduler_lock(token)


def create_scheduler() -> BlockingScheduler:
    """Build the single APScheduler instance configured with the weekly cron job."""
    settings = get_settings()
    scheduler = BlockingScheduler(timezone="UTC")
    trigger = CronTrigger(
        day_of_week=settings.weekly_scan_day_of_week,
        hour=settings.weekly_scan_hour,
        minute=settings.weekly_scan_minute,
        timezone="UTC",
    )
    scheduler.add_job(
        run_weekly_scan_job,
        trigger=trigger,
        id="weekly_competitor_scan",
        name="Weekly Competitor Page Scan",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
    )
    return scheduler


def main() -> None:
    """Run the dedicated single APScheduler process."""
    settings = get_settings()
    configure_logging(settings.log_level)
    scheduler = create_scheduler()
    logger.info(
        "Starting dedicated APScheduler process",
        extra={
            "day_of_week": settings.weekly_scan_day_of_week,
            "hour": settings.weekly_scan_hour,
            "minute": settings.weekly_scan_minute,
        },
    )
    scheduler.start()


if __name__ == "__main__":
    main()
