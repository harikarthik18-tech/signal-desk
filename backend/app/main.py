import time
import uuid

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.routes.agent import router as agent_router
from app.api.routes.auth import router as auth_router
from app.api.routes.chat import router as chat_router
from app.api.routes.collection import router as collection_router
from app.api.routes.competitors import router as competitors_router
from app.api.routes.dashboard import router as dashboard_router
from app.api.routes.digest import router as digest_router
from app.api.routes.guardrails import router as guardrails_router
from app.api.routes.health import router as health_router
from app.api.routes.insights import router as insights_router
from app.api.routes.integrations import router as integrations_router
from app.api.routes.knowledge import router as knowledge_router
from app.api.routes.reports import router as reports_router
from app.api.routes.research_workflows import router as research_workflows_router
from app.api.routes.reviews import router as reviews_router
from app.api.routes.scans import router as scans_router
from app.core.config import get_settings
from app.core.logging import configure_logging, get_logger
from app.core.metrics import (
    HTTP_REQUEST_DURATION_SECONDS,
    HTTP_REQUESTS_TOTAL,
    metrics_response,
)
from app.services.pii_guard import PIIDetectedError


def create_app() -> FastAPI:
    """Create and configure the stateless FastAPI application instance."""
    settings = get_settings()
    configure_logging(settings.log_level)
    if settings.sentry_dsn.strip():
        import sentry_sdk

        sentry_sdk.init(
            dsn=settings.sentry_dsn.strip(),
            environment=settings.app_env,
            traces_sample_rate=settings.sentry_traces_sample_rate,
            send_default_pii=False,
        )
    logger = get_logger("signaldesk.api")

    app = FastAPI(
        title=settings.app_name,
        version="0.1.0",
        docs_url="/docs",
        redoc_url="/redoc",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.middleware("http")
    async def structured_request_logging(request: Request, call_next):
        request_id = request.headers.get("X-Request-ID") or str(uuid.uuid4())
        start = time.perf_counter()
        response = await call_next(request)
        elapsed = time.perf_counter() - start
        duration_ms = round(elapsed * 1000, 2)
        response.headers["X-Request-ID"] = request_id
        HTTP_REQUESTS_TOTAL.labels(
            method=request.method,
            path=request.url.path,
            status_code=str(response.status_code),
        ).inc()
        HTTP_REQUEST_DURATION_SECONDS.labels(
            method=request.method,
            path=request.url.path,
        ).observe(elapsed)
        logger.info(
            "HTTP request completed",
            extra={
                "request_id": request_id,
                "method": request.method,
                "path": request.url.path,
                "status_code": response.status_code,
                "duration_ms": duration_ms,
            },
        )
        return response

    @app.exception_handler(PIIDetectedError)
    async def pii_detected_handler(_request: Request, exc: PIIDetectedError):
        return JSONResponse(
            status_code=422,
            content={
                "detail": str(exc),
                "pii_guardrail": exc.result.to_summary(),
            },
        )

    app.include_router(health_router)
    app.include_router(auth_router)
    app.include_router(competitors_router)
    app.include_router(collection_router)
    app.include_router(scans_router)
    app.include_router(insights_router)
    app.include_router(reviews_router)
    app.include_router(dashboard_router)
    app.include_router(reports_router)
    app.include_router(chat_router)
    app.include_router(digest_router)
    app.include_router(agent_router)
    app.include_router(research_workflows_router)
    app.include_router(knowledge_router)
    app.include_router(integrations_router)
    app.include_router(guardrails_router)

    @app.get("/metrics", include_in_schema=False)
    def prometheus_metrics():
        return metrics_response()

    return app


app = create_app()
