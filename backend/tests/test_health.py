import json
import logging
from pathlib import Path

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect

from app.core.logging import JsonFormatter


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


def test_alembic_initial_migration_upgrade_and_downgrade(
    tmp_path: Path, monkeypatch
) -> None:
    backend_dir = Path(__file__).resolve().parent.parent
    db_file = tmp_path / "alembic_check.db"
    db_url = f"sqlite:///{db_file}"

    monkeypatch.setenv("DATABASE_URL", db_url)
    from app.core.config import get_settings

    get_settings.cache_clear()
    try:
        alembic_cfg = Config(str(backend_dir / "alembic.ini"))
        alembic_cfg.set_main_option("script_location", str(backend_dir / "alembic"))

        command.upgrade(alembic_cfg, "head")
        engine = create_engine(db_url)
        tables = set(inspect(engine).get_table_names())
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
        assert expected.issubset(tables)
        engine.dispose()

        command.downgrade(alembic_cfg, "base")
        engine = create_engine(db_url)
        remaining = set(inspect(engine).get_table_names())
        assert expected.isdisjoint(remaining)
        engine.dispose()
    finally:
        get_settings.cache_clear()


def test_settings_parses_env_example_cors_origins() -> None:
    from app.core.config import Settings

    env_example = Path(__file__).resolve().parent.parent / ".env.example"
    cfg = Settings(_env_file=env_example)
    assert "http://localhost:5173" in cfg.cors_origins
    assert "http://127.0.0.1:5173" in cfg.cors_origins
