from celery import Celery
from kombu import Queue

from app.core.config import get_settings


def create_celery_app() -> Celery:
    """Create and configure the SignalDesk Celery application."""
    settings = get_settings()
    app = Celery(
        "signaldesk",
        broker=settings.resolved_celery_broker_url(),
        backend=settings.resolved_celery_result_backend(),
        include=["app.workers.tasks"],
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
        task_default_queue="signaldesk.scans",
        task_queues=(
            Queue("signaldesk.scans"),
            Queue(settings.dlq_queue_name),
        ),
        task_routes={
            "app.workers.tasks.dead_letter_sink": {"queue": settings.dlq_queue_name},
        },
        broker_connection_retry_on_startup=False,
    )
    return app


celery_app = create_celery_app()
