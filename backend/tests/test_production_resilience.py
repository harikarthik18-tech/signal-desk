import gzip
import os
from pathlib import Path
import sqlite3
import subprocess

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session
import yaml

from app.core.config import Settings
from app.models.competitor import Competitor
from app.models.report import Report
from app.models.snapshot import Snapshot
from app.models.tracked_page import TrackedPage
from app.models.user import User
from app.services.cache import CacheClient
from app.services.extractor import hash_text
from app.services.object_storage import ObjectStorageService, archive_old_snapshots
from tests.conftest import register_user


def test_metrics_and_health_when_redis_is_down(
    client: TestClient, monkeypatch
) -> None:
    # Point cache client at an unreachable Redis port to simulate Redis outage
    broken_cache = CacheClient(redis_url="redis://127.0.0.1:6399/0")
    monkeypatch.setattr("app.api.routes.health.cache_client", broken_cache)
    monkeypatch.setattr("app.api.routes.dashboard.cache_client", broken_cache)
    monkeypatch.setattr("app.api.routes.competitors.cache_client", broken_cache)

    health = client.get("/health")
    assert health.status_code == 200
    h = health.json()
    assert h["status"] == "ok"
    assert h["database"] == "ok"
    assert h["redis"] == "degraded"

    # App still handles auth, writes, and DB-fallback reads when Redis is down
    headers = register_user(client, "redisdown@example.com")
    create = client.post(
        "/api/competitors",
        json={"name": "ResilientCo"},
        headers=headers,
    )
    assert create.status_code == 201

    dash = client.get("/api/dashboard", headers=headers)
    assert dash.status_code == 200
    assert dash.json()["counts"]["competitors_count"] == 1

    comps = client.get("/api/competitors", headers=headers)
    assert comps.status_code == 200
    assert comps.json()[0]["name"] == "ResilientCo"

    metrics = client.get("/metrics")
    assert metrics.status_code == 200
    assert "signaldesk_http_requests_total" in metrics.text
    assert "signaldesk_http_request_duration_seconds" in metrics.text


def test_object_storage_snapshot_archival_and_stateless_report_download(
    client: TestClient,
    db_session: Session,
    monkeypatch,
) -> None:
    store: dict[str, bytes] = {}

    class FakeStorage(ObjectStorageService):
        @property
        def is_configured(self) -> bool:
            return True

        def put_bytes(self, key: str, data: bytes, *, content_type: str = "") -> str:
            store[key] = data
            return key

        def get_bytes(self, key: str):
            return store.get(key)

    headers = register_user(client, "s3@example.com")
    owner = db_session.query(User).filter(User.email == "s3@example.com").one()
    comp = client.post("/api/competitors", json={"name": "S3Co"}, headers=headers).json()
    page = client.post(
        f"/api/competitors/{comp['id']}/pages",
        json={"url": "https://s3co.example/pricing"},
        headers=headers,
    ).json()

    from datetime import datetime, timedelta, timezone

    old_snap = Snapshot(
        user_id=owner.id,
        tracked_page_id=page["id"],
        content_text="Archived snapshot text $99",
        content_hash=hash_text("Archived snapshot text $99"),
        fetched_at=datetime.now(timezone.utc) - timedelta(days=45),
    )
    db_session.add(old_snap)
    db_session.commit()
    db_session.refresh(old_snap)

    archived_count = archive_old_snapshots(
        db_session, storage=FakeStorage(), older_than_days=30
    )
    assert archived_count == 1
    db_session.refresh(old_snap)
    assert old_snap.storage_key is not None
    assert gzip.decompress(store[old_snap.storage_key]).decode("utf-8") == "Archived snapshot text $99"

    # Simulate report present in S3 while local disk file is absent (different API container)
    store["reports/user_1/stateless.pdf"] = b"%PDF-1.4\n%stateless-pdf-bytes"
    rep = Report(
        user_id=owner.id,
        title="Stateless S3 Report",
        status="generated",
        storage_key="reports/user_1/stateless.pdf",
        file_path="/nonexistent/path/stateless.pdf",
        finding_count=1,
    )
    db_session.add(rep)
    db_session.commit()
    db_session.refresh(rep)

    monkeypatch.setattr("app.api.routes.reports.ObjectStorageService", FakeStorage)
    dl = client.get(f"/api/reports/{rep.id}/download", headers=headers)
    assert dl.status_code == 200
    assert dl.content == b"%PDF-1.4\n%stateless-pdf-bytes"


def test_backup_and_restore_scripts_roundtrip(tmp_path: Path) -> None:
    repo_root = Path(__file__).resolve().parent.parent.parent
    backup_script = repo_root / "infra" / "scripts" / "backup.sh"
    restore_script = repo_root / "infra" / "scripts" / "restore.sh"

    source_db = tmp_path / "source.db"
    backup_dir = tmp_path / "backups"
    restored_db = tmp_path / "restored.db"

    conn = sqlite3.connect(source_db)
    conn.execute("CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT NOT NULL);")
    conn.execute("INSERT INTO items (name) VALUES ('SignalDesk Verified Finding');")
    conn.commit()
    conn.close()

    env = os.environ.copy()
    env["DATABASE_URL"] = f"sqlite:///{source_db}"

    # Run with relative backup dir to verify .sha256 checksum path portability
    backup_res = subprocess.run(
        ["bash", str(backup_script), "./rel_backups"],
        cwd=tmp_path,
        env=env,
        capture_output=True,
        text=True,
        check=True,
    )
    created_line = next(
        line for line in backup_res.stdout.splitlines() if line.startswith("BACKUP_CREATED=")
    )
    backup_file = (tmp_path / created_line.split("=", 1)[1].strip()).resolve()
    assert backup_file.is_file()
    assert Path(f"{backup_file}.sha256").is_file()

    # Restore into a brand-new database target
    restore_env = os.environ.copy()
    restore_env["DATABASE_URL"] = f"sqlite:///{restored_db}"
    subprocess.run(
        ["bash", str(restore_script), "./rel_backups/" + backup_file.name],
        cwd=tmp_path,
        env=restore_env,
        capture_output=True,
        text=True,
        check=True,
    )

    r_conn = sqlite3.connect(restored_db)
    rows = r_conn.execute("SELECT name FROM items;").fetchall()
    r_conn.close()
    assert rows == [("SignalDesk Verified Finding",)]


def test_production_yaml_and_shell_configs_are_valid() -> None:
    repo_root = Path(__file__).resolve().parent.parent.parent
    yaml_files = [
        repo_root / "infra" / "docker-compose.prod.yml",
        repo_root / "infra" / "prometheus" / "prometheus.yml",
        repo_root / "infra" / "prometheus" / "alerts.yml",
        repo_root / "infra" / "grafana" / "provisioning" / "datasources" / "prometheus.yml",
    ]
    for path in yaml_files:
        parsed = yaml.safe_load(path.read_text(encoding="utf-8"))
        assert isinstance(parsed, dict), f"Invalid YAML in {path}"

    compose = yaml.safe_load((repo_root / "infra" / "docker-compose.prod.yml").read_text())
    services = compose["services"]
    for required in (
        "nginx",
        "frontend",
        "api-1",
        "api-2",
        "worker",
        "scheduler",
        "postgres-primary",
        "postgres-replica",
        "pgbouncer",
        "redis",
        "minio",
        "ollama-primary",
        "ollama-secondary",
        "backup",
        "prometheus",
        "grafana",
    ):
        assert required in services

    for script in (
        repo_root / "infra" / "nginx" / "generate-self-signed-cert.sh",
        repo_root / "infra" / "postgres" / "init-primary.sh",
        repo_root / "infra" / "postgres" / "init-replica.sh",
        repo_root / "infra" / "scripts" / "backup.sh",
        repo_root / "infra" / "scripts" / "restore.sh",
    ):
        subprocess.run(["bash", "-n", str(script)], check=True)
