import asyncio
from contextlib import asynccontextmanager
import time
import uuid

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes.auth import router as auth_router
from app.api.routes.connectors import router as connectors_router
from app.api.routes.runs import router as runs_router
from app.api.routes.review import router as review_router
from app.api.routes.account import router as account_router
from app.api.routes.telegram import router as telegram_router
from app.api.routes.health import router as health_router
from app.api.routes.intake import router as intake_router
from app.api.routes.knowledge import router as knowledge_router
from app.api.routes.profile import router as profile_router
from app.api.routes.projects import router as projects_router
from app.core.config import get_settings
from app.core.logging import configure_logging, get_logger
from app.workers.telegram_poller import run_polling_loop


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

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        poller_task = None
        if settings.telegram_polling_enabled and (settings.telegram_bot_token or "").strip():
            poller_task = asyncio.create_task(run_polling_loop(settings))
        try:
            yield
        finally:
            if poller_task is not None:
                poller_task.cancel()
                try:
                    await poller_task
                except asyncio.CancelledError:
                    pass

    app = FastAPI(
        title=settings.app_name,
        version="0.1.0",
        docs_url="/docs",
        redoc_url="/redoc",
        lifespan=lifespan,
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

    app.include_router(health_router)
    app.include_router(auth_router)
    app.include_router(projects_router)
    app.include_router(intake_router)
    app.include_router(profile_router)
    app.include_router(connectors_router)
    app.include_router(runs_router)
    app.include_router(review_router)
    app.include_router(account_router)
    app.include_router(telegram_router)
    # Knowledge Hub (memories + conversations + assistant): unchanged.
    app.include_router(knowledge_router)

    return app


app = create_app()
