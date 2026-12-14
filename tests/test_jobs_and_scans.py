import socket
from pathlib import Path

from fastapi.testclient import TestClient
import pytest
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import Settings
from app.models.change import Change
from app.models.competitor import Competitor
from app.models.dead_letter_job import DeadLetterJob
from app.models.snapshot import Snapshot
from app.models.tracked_page import TrackedPage
from app.services.collector import CollectionOutcome
from app.workers import celery_app as celery_module
from app.workers import tasks as tasks_module
from app.workers.locks import scan_lock_manager
from app.workers.scheduler import create_scheduler, run_weekly_scan_job
from tests.conftest import register_user


@pytest.fixture()
def eager_celery(db_session: Session, monkeypatch):
    """Configure Celery to execute tasks eagerly against the test SQLite session."""
    bind_engine = db_session.get_bind()
    TestSession = sessionmaker(autocommit=False, autoflush=False, bind=bind_engine)
    tasks_module.set_worker_session_factory(TestSession)

    monkeypatch.setattr(celery_module.celery_app.conf, "task_always_eager", True)
    monkeypatch.setattr(celery_module.celery_app.conf, "task_eager_propagates", False)
    scan_lock_manager.clear_local_locks()
    monkeypatch.setattr(scan_lock_manager, "_get_redis_client", lambda: None)

    yield TestSession

    scan_lock_manager.clear_local_locks()
    tasks_module.reset_worker_session_factory()


def test_scan_now_unchanged_vs_edited_page(
    client: TestClient,
    db_session: Session,
    eager_celery,
    monkeypatch,
) -> None:
    headers = register_user(client, "scanner@example.com")
    comp = client.post(
        "/api/competitors",
        json={"name": "BetaCorp", "domain": "betacorp.example"},
        headers=headers,
    ).json()
    page_data = client.post(
        f"/api/competitors/{comp['id']}/pages",
        json={"url": "https://betacorp.example/pricing", "page_type": "pricing"},
        headers=headers,
    ).json()
    page_id = page_data["id"]

    pages_content = {
        "step": 0,
        "texts": [
            "BetaCorp Pricing\nStarter $15/mo",
            "BetaCorp Pricing\nStarter $15/mo",  # unchanged
            "BetaCorp Pricing\nStarter $25/mo\nAI Addon $10/mo",  # edited
        ],
    }

    async def fake_collect(db: Session, tracked_page: TrackedPage, settings=None):
        idx = pages_content["step"]
        pages_content["step"] += 1
        text = pages_content["texts"][idx]
        from app.services.extractor import hash_text

        snap = Snapshot(
            user_id=tracked_page.user_id,
            tracked_page_id=tracked_page.id,
            content_text=text,
            content_hash=hash_text(text),
            http_status=200,
            fetch_method="httpx",
        )
        db.add(snap)
        tracked_page.last_status = "ok"
        db.commit()
        db.refresh(snap)
        return CollectionOutcome(
            success=True,
            status="ok",
            warning=None,
            snapshot=snap,
            kept_previous_snapshot=False,
        )

    monkeypatch.setattr(tasks_module, "collect_tracked_page", fake_collect)
    from app.models.insight import Insight

    def fake_analyze(db: Session, change: Change, settings=None):
        ins = Insight(
            user_id=change.user_id,
            change_id=change.id,
            summary="AI summary unavailable",
            analysis_status="no_ai",
            is_verified=False,
        )
        db.add(ins)
        db.commit()
        db.refresh(ins)
        return ins

    monkeypatch.setattr(tasks_module, "analyze_change_sync", fake_analyze)

    # 1. Baseline scan -> 0 changes
    r1 = client.post("/api/scans/now", headers=headers)
    assert r1.status_code == 202
    assert r1.json()["queued_count"] == 1
    assert client.get("/api/changes", headers=headers).json() == []

    # 2. Unchanged scan -> still 0 changes
    r2 = client.post("/api/scans/now", headers=headers)
    assert r2.status_code == 202
    assert client.get("/api/changes", headers=headers).json() == []

    # 3. Edited page scan -> creates 1 change
    r3 = client.post(f"/api/scans/pages/{page_id}", headers=headers)
    assert r3.status_code == 202
    changes = client.get("/api/changes", headers=headers).json()
    assert len(changes) == 1
    assert "Starter $15/mo" in (changes[0]["removed_text"] or "")
    assert "Starter $25/mo" in (changes[0]["added_text"] or "")


def test_duplicate_scan_protection_blocks_concurrent_scan(
    client: TestClient,
    eager_celery,
    monkeypatch,
) -> None:
    headers = register_user(client, "dup@example.com")
    comp = client.post(
        "/api/competitors",
        json={"name": "LockCo"},
        headers=headers,
    ).json()
    page = client.post(
        f"/api/competitors/{comp['id']}/pages",
        json={"url": "https://lockco.example/pricing"},
        headers=headers,
    ).json()
    page_id = page["id"]

    # Hold lock simulating an active worker job
    held_token = scan_lock_manager.acquire_page_lock(page_id)
    assert held_token is not None

    # Direct page scan returns 409 Conflict
    dup_single = client.post(f"/api/scans/pages/{page_id}", headers=headers)
    assert dup_single.status_code == 409

    # Bulk scan-now skips duplicate cleanly
    dup_bulk = client.post("/api/scans/now", headers=headers)
    assert dup_bulk.status_code == 202
    assert dup_bulk.json()["queued_count"] == 0
    assert dup_bulk.json()["skipped_duplicate_count"] == 1

    # Wrong token cannot release the lock
    assert scan_lock_manager.release_page_lock(page_id, "wrong-token") is False
    assert scan_lock_manager.release_page_lock(page_id, held_token) is True


def test_failing_job_retries_and_reaches_dead_letter_queue(
    client: TestClient,
    db_session: Session,
    eager_celery,
    monkeypatch,
) -> None:
    user_a = register_user(client, "dlq-owner@example.com")
    user_b = register_user(client, "dlq-other@example.com")

    comp = client.post(
        "/api/competitors",
        json={"name": "FailCo"},
        headers=user_a,
    ).json()
    page = client.post(
        f"/api/competitors/{comp['id']}/pages",
        json={"url": "https://failco.example/pricing"},
        headers=user_a,
    ).json()
    page_id = page["id"]

    fast_settings = Settings(
        celery_max_retries=2,
        celery_retry_backoff_seconds=0,
        celery_task_always_eager=True,
    )
    monkeypatch.setattr(tasks_module, "get_settings", lambda: fast_settings)

    attempts = {"count": 0}

    async def exploding_collect(*args, **kwargs):
        attempts["count"] += 1
        raise RuntimeError("Simulated fatal worker failure")

    monkeypatch.setattr(tasks_module, "collect_tracked_page", exploding_collect)

    scan_res = client.post(f"/api/scans/pages/{page_id}", headers=user_a)
    assert scan_res.status_code == 202

    # 1 initial attempt + 2 retries = 3 total attempts
    assert attempts["count"] == 3

    # Owner sees the dead-lettered job
    dlq_res = client.get("/api/scans/dlq", headers=user_a)
    assert dlq_res.status_code == 200
    dlq_items = dlq_res.json()
    assert len(dlq_items) == 1
    assert dlq_items[0]["tracked_page_id"] == page_id
    assert dlq_items[0]["retries"] == 2
    assert "Simulated fatal worker failure" in dlq_items[0]["error_message"]

    # Second user cannot see it
    assert client.get("/api/scans/dlq", headers=user_b).json() == []

    # Lock is released after DLQ routing so future scans can run
    reacquired = scan_lock_manager.acquire_page_lock(page_id)
    assert reacquired is not None
    scan_lock_manager.release_page_lock(page_id, reacquired)


def test_weekly_scheduler_configuration_and_dispatch(
    client: TestClient,
    eager_celery,
    monkeypatch,
) -> None:
    scheduler = create_scheduler()
    jobs = scheduler.get_jobs()
    assert len(jobs) == 1
    assert jobs[0].id == "weekly_competitor_scan"
    assert jobs[0].max_instances == 1

    headers = register_user(client, "sched@example.com")
    comp = client.post(
        "/api/competitors",
        json={"name": "SchedCo"},
        headers=headers,
    ).json()
    client.post(
        f"/api/competitors/{comp['id']}/pages",
        json={"url": "https://schedco.example/pricing"},
        headers=headers,
    )

    called = {"pages": []}

    async def fake_collect(db: Session, tracked_page: TrackedPage, settings=None):
        called["pages"].append(tracked_page.id)
        return CollectionOutcome(
            success=False,
            status="warning",
            warning="noop",
            snapshot=None,
            kept_previous_snapshot=False,
        )

    monkeypatch.setattr(tasks_module, "collect_tracked_page", fake_collect)
    from app.models.insight import Insight

    def fake_analyze(db: Session, change: Change, settings=None):
        ins = Insight(
            user_id=change.user_id,
            change_id=change.id,
            summary="AI summary unavailable",
            analysis_status="no_ai",
            is_verified=False,
        )
        db.add(ins)
        db.commit()
        db.refresh(ins)
        return ins

    monkeypatch.setattr(tasks_module, "analyze_change_sync", fake_analyze)
    run_weekly_scan_job()
    assert len(called["pages"]) == 1
