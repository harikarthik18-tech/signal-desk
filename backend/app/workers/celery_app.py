import ssl

from celery import Celery
from celery.schedules import crontab
from kombu import Queue

from app.core.config import get_settings


def create_celery_app() -> Celery:
    """Create and configure the SignalDesk Celery application."""
    settings = get_settings()
    broker_url = settings.resolved_celery_broker_url()
    backend_url = settings.resolved_celery_result_backend()
    app = Celery(
        "signaldesk",
        broker=broker_url,
        backend=backend_url,
        include=["app.workers.tasks"],
    )
    ssl_opts = {"ssl_cert_reqs": ssl.CERT_REQUIRED} if broker_url.startswith("rediss://") else None
    backend_ssl_opts = (
        {"ssl_cert_reqs": ssl.CERT_REQUIRED} if backend_url.startswith("rediss://") else None
    )
    app.conf.update(
        task_serializer="json",
        accept_content=["json"],
        result_serializer="json",
        timezone="UTC",
        enable_utc=True,
        task_acks_late=True,
        worker_prefetch_multiplier=1,
        task_always_eager=settings.celery_task_always_eager,
        task_eager_propagates=False,
        broker_use_ssl=ssl_opts,
        redis_backend_use_ssl=backend_ssl_opts,
        task_default_queue="signaldesk.scans",
        task_queues=(
            Queue("signaldesk.scans"),
            Queue(settings.dlq_queue_name),
        ),
        task_routes={
            "app.workers.tasks.dead_letter_sink": {"queue": settings.dlq_queue_name},
        },
        broker_connection_retry_on_startup=False,
        beat_schedule={
            "archive-old-snapshots-weekly": {
                "task": "app.workers.tasks.archive_old_snapshots_task",
                "schedule": crontab(day_of_week="mon", hour=3, minute=0),
            },
            "send-weekly-digests": {
                "task": "app.workers.tasks.send_weekly_digests_task",
                "schedule": crontab(day_of_week="mon", hour=8, minute=0),
            },
        },
    )
    return app


celery_app = create_celery_app()
