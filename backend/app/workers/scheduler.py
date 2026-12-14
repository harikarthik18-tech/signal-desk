from apscheduler.schedulers.blocking import BlockingScheduler
from apscheduler.triggers.cron import CronTrigger

from app.core.config import get_settings
from app.core.logging import configure_logging, get_logger
from app.workers.tasks import dispatch_weekly_scans

logger = get_logger("signaldesk.scheduler")


def run_weekly_scan_job() -> None:
    """Execute the weekly scan dispatch job."""
    results = dispatch_weekly_scans()
    queued = sum(1 for item in results if item.queued)
    skipped = sum(1 for item in results if item.duplicate_skipped)
    logger.info(
        "Weekly scan batch dispatched",
        extra={"total": len(results), "queued": queued, "duplicate_skipped": skipped},
    )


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
