import os
from pathlib import Path
import sys
from typing import Dict, Generator
from urllib.parse import urlparse

from dotenv import dotenv_values
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session, sessionmaker

# Ensure backend/app is importable from repo root
REPO_ROOT = Path(__file__).resolve().parent.parent
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))


def _resolve_test_database_url() -> str:
    env_file_values = dotenv_values(REPO_ROOT / ".env")
    url = (
        os.environ.get("TEST_DATABASE_URL")
        or env_file_values.get("TEST_DATABASE_URL")
        or ""
    ).strip()
    if not url:
        raise RuntimeError(
            "TEST_DATABASE_URL must be set (pointing to the signaldesk_test TiDB schema). "
            "SQLite is strictly disabled."
        )
    if url.lower().startswith("sqlite"):
        raise RuntimeError("SQLite is strictly disabled in tests. Use signaldesk_test on TiDB.")
    db_name = urlparse(url).path.lstrip("/").split("/")[0]
    if "test" not in db_name.lower():
        raise RuntimeError(
            f"Refusing to run pytest against non-test database '{db_name}'. "
            "Configure TEST_DATABASE_URL with /signaldesk_test."
        )
    return url


_TEST_DB_URL = _resolve_test_database_url()

# Bind test process strictly to signaldesk_test and disable live external APIs by default.
os.environ["DATABASE_URL"] = _TEST_DB_URL
os.environ["DATABASE_READ_URL"] = ""
for _external_var in (
    "GROQ_API_KEY",
    "TAVILY_API_KEY",
    "GEMINI_API_KEY",
    "GROQ_WHISPER_API_KEY",
    "TELEGRAM_BOT_TOKEN",
    "TELEGRAM_BOT_USERNAME",
    "TELEGRAM_WEBHOOK_SECRET",
    "SLACK_WEBHOOK_URL",
    "JINA_API_KEY",
    "REDDIT_CLIENT_ID",
    "REDDIT_CLIENT_SECRET",
    "PRODUCTHUNT_TOKEN",
    "NOTION_TOKEN",
    "NOTION_DATABASE_ID",
    "GOOGLE_SERVICE_ACCOUNT_FILE",
    "GOOGLE_SHEETS_SPREADSHEET_ID",
    "GOOGLE_CALENDAR_ID",
    "LANGFUSE_PUBLIC_KEY",
    "LANGFUSE_SECRET_KEY",
    "SENTRY_DSN",
    "CLOUDINARY_CLOUD_NAME",
    "CLOUDINARY_API_KEY",
    "CLOUDINARY_API_SECRET",
    "SMTP_HOST",
    "SMTP_USERNAME",
    "SMTP_PASSWORD",
    "SMTP_FROM",
    "UPSTASH_REDIS_REST_URL",
    "UPSTASH_REDIS_REST_TOKEN",
):
    os.environ[_external_var] = ""
os.environ["REDIS_URL"] = "redis://localhost:6379/0"
# Free no-key sources are on by default in the app; keep tests offline.
os.environ["HACKERNEWS_ENABLED"] = "false"
os.environ["JINA_READER_ENABLED"] = "false"
os.environ["TELEGRAM_POLLING_ENABLED"] = "false"

from app.core.config import get_settings

get_settings.cache_clear()

from app.db.base import Base
from app.db.session import build_engine, get_db, get_read_db, get_session_factory
from app.main import create_app
import app.models  # noqa: F401

_TEST_ENGINE = build_engine(_TEST_DB_URL)
_TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=_TEST_ENGINE)


@pytest.fixture(scope="session", autouse=True)
def _prepare_test_schema() -> Generator[None, None, None]:
    """Rebuild all application tables in signaldesk_test so new columns always exist."""
    Base.metadata.drop_all(bind=_TEST_ENGINE)
    Base.metadata.create_all(bind=_TEST_ENGINE)
    session = _TestingSessionLocal()
    try:
        _truncate_all_tables(session)
    finally:
        session.close()
    yield
    _TEST_ENGINE.dispose()


def _truncate_all_tables(session: Session) -> None:
    for table in reversed(Base.metadata.sorted_tables):
        session.execute(table.delete())
    session.commit()


@pytest.fixture()
def db_session() -> Generator[Session, None, None]:
    """Provide an isolated TiDB test session per test (signaldesk_test only)."""
    Base.metadata.create_all(bind=_TEST_ENGINE)
    session = _TestingSessionLocal()
    try:
        yield session
    finally:
        session.rollback()
        _truncate_all_tables(session)
        session.close()


@pytest.fixture()
def client(db_session: Session) -> Generator[TestClient, None, None]:
    """Provide a FastAPI TestClient wired to the isolated TiDB test DB."""
    app = create_app()

    def _override_get_db() -> Generator[Session, None, None]:
        db_session.commit()
        db_session.expire_all()
        try:
            yield db_session
        finally:
            pass

    app.dependency_overrides[get_db] = _override_get_db
    app.dependency_overrides[get_read_db] = _override_get_db
    app.dependency_overrides[get_session_factory] = lambda: _TestingSessionLocal
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


def register_user(
    client: TestClient,
    email: str,
    password: str = "StrongPass123!",
    full_name: str = "Founder User",
) -> Dict[str, str]:
    """Register a user and return Authorization headers."""
    response = client.post(
        "/api/auth/register",
        json={"email": email, "password": password, "full_name": full_name},
    )
    assert response.status_code == 201, response.text
    token = response.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}
