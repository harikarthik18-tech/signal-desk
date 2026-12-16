import socket

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.logging import get_logger
from app.db.session import get_db, get_read_db
from app.schemas.health import HealthResponse
from app.services.cache import cache_client

router = APIRouter(tags=["health"])
logger = get_logger(__name__)


@router.get("/")
def root() -> dict[str, str]:
    """Root landing response pointing to health check and interactive API docs."""
    settings = get_settings()
    return {
        "service": settings.app_name,
        "status": "ok",
        "health": "/health",
        "docs": "/docs",
        "metrics": "/metrics",
    }


@router.get("/health", response_model=HealthResponse)
def health_check(
    response: Response,
    db: Session = Depends(get_db),
    read_db: Session = Depends(get_read_db),
) -> HealthResponse:
    """Stateless health check verifying database, read-replica, and Redis cache."""
    settings = get_settings()
    db_status = "ok"
    replica_status = "ok"
    overall_status = "ok"

    try:
        db.execute(text("SELECT 1"))
    except Exception as exc:  # pragma: no cover - defensive runtime guard
        logger.error("Health check database probe failed", extra={"error": str(exc)})
        db_status = "error"
        overall_status = "degraded"
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE

    try:
        read_db.execute(text("SELECT 1"))
    except Exception:
        replica_status = "error"

    redis_status = "ok" if cache_client.ping() else "degraded"

    return HealthResponse(
        status=overall_status,
        service=settings.app_name,
        environment=settings.app_env,
        database=db_status,
        read_replica=replica_status,
        redis=redis_status,
        instance_id=socket.gethostname(),
    )
