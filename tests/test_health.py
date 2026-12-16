import json
import logging
import os
from pathlib import Path

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import inspect

from app.core.logging import JsonFormatter
from app.db.session import build_engine


def test_root_and_health_endpoint(client: TestClient) -> None:
    root_res = client.get("/")
    assert root_res.status_code == 200
    assert root_res.json()["docs"] == "/docs"

    response = client.get("/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"
    assert data["service"] == "SignalDesk AI"
    assert data["database"] == "ok"
    assert "X-Request-ID" in response.headers


def test_json_log_formatter_emits_valid_json() -> None:
    formatter = JsonFormatter()
    record = logging.LogRecord(
        name="signaldesk.test",
        level=logging.INFO,
        pathname=__file__,
        lineno=1,
        msg="Structured log test",
        args=(),
        exc_info=None,
    )
    record.request_id = "req-123"
    output = formatter.format(record)
    parsed = json.loads(output)
    assert parsed["level"] == "INFO"
    assert parsed["logger"] == "signaldesk.test"
    assert parsed["message"] == "Structured log test"
    assert parsed["request_id"] == "req-123"
    assert "timestamp" in parsed


def test_alembic_initial_migration_upgrade_and_downgrade(monkeypatch) -> None:
    backend_dir = Path(__file__).resolve().parent.parent / "backend"
    db_url = os.environ["DATABASE_URL"]
    assert not db_url.lower().startswith("sqlite")

    monkeypatch.setenv("DATABASE_URL", db_url)
    from app.core.config import get_settings

    get_settings.cache_clear()
    alembic_cfg = Config(str(backend_dir / "alembic.ini"))
    alembic_cfg.set_main_option("script_location", str(backend_dir / "alembic"))

    expected = {
        "users",
        "competitors",
        "tracked_pages",
        "snapshots",
        "changes",
        "insights",
        "reviews",
        "reports",
        "dead_letter_jobs",
    }

    try:
        # Start cleanly from base (including alembic_version) so pre-created tables don't conflict
        from sqlalchemy import text
        from app.db.base import Base

        temp_engine = build_engine(db_url)
        Base.metadata.drop_all(bind=temp_engine)
        with temp_engine.begin() as conn:
            conn.execute(text("DROP TABLE IF EXISTS alembic_version"))
        temp_engine.dispose()

        command.upgrade(alembic_cfg, "head")
        engine = build_engine(db_url)
        tables = set(inspect(engine).get_table_names())
        assert expected.issubset(tables)
        engine.dispose()

        command.downgrade(alembic_cfg, "base")
        engine = build_engine(db_url)
        remaining = set(inspect(engine).get_table_names())
        assert expected.isdisjoint(remaining)
        engine.dispose()
    finally:
        command.upgrade(alembic_cfg, "head")
        get_settings.cache_clear()
