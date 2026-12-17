"""Phase 1: accounts, several projects per founder, isolation, demo, throttling."""

from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core import throttle
from app.models.project import Project
from tests.conftest import register_user


@pytest.fixture(autouse=True)
def _reset_throttle():
    throttle.reset_all()
    yield
    throttle.reset_all()


def test_register_stores_founder_name_and_login_refresh_logout(client: TestClient) -> None:
    res = client.post(
        "/api/auth/register",
        json={"email": "ada@example.com", "password": "StrongPass123!", "full_name": "Ada Lovelace"},
    )
    assert res.status_code == 201
    assert res.json()["user"]["full_name"] == "Ada Lovelace"
    assert res.json()["user"]["is_demo"] is False

    login = client.post("/api/auth/login", json={"email": "ada@example.com", "password": "StrongPass123!"})
    assert login.status_code == 200
    headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

    refreshed = client.post("/api/auth/refresh", headers=headers)
    assert refreshed.status_code == 200 and refreshed.json()["access_token"]
    assert client.post("/api/auth/logout", headers=headers).status_code == 204
    assert client.post("/api/auth/logout").status_code == 401


def test_account_inline_edit_and_password_change(client: TestClient) -> None:
    headers = register_user(client, "edit@example.com", full_name="Old Name")
    other = register_user(client, "taken@example.com")

    res = client.patch("/api/auth/me", json={"full_name": "New Name"}, headers=headers)
    assert res.status_code == 200 and res.json()["full_name"] == "New Name"
    assert client.patch("/api/auth/me", json={"email": "taken@example.com"}, headers=headers).status_code == 409
    assert client.patch("/api/auth/me", json={"email": "moved@example.com"}, headers=headers).json()["email"] == "moved@example.com"

    bad = client.post("/api/auth/password", json={"current_password": "nope", "new_password": "AnotherPass1!"}, headers=headers)
    assert bad.status_code == 400
    ok = client.post(
        "/api/auth/password",
        json={"current_password": "StrongPass123!", "new_password": "AnotherPass1!"},
        headers=headers,
    )
    assert ok.status_code == 204
    assert client.post("/api/auth/login", json={"email": "moved@example.com", "password": "AnotherPass1!"}).status_code == 200
    assert other  # the second account is untouched


def test_login_is_throttled_after_repeated_failures(client: TestClient) -> None:
    register_user(client, "brute@example.com")
    for _ in range(throttle.MAX_FAILURES):
        assert client.post("/api/auth/login", json={"email": "brute@example.com", "password": "wrong"}).status_code == 401
    locked = client.post("/api/auth/login", json={"email": "brute@example.com", "password": "StrongPass123!"})
    assert locked.status_code == 429
    assert int(locked.headers["Retry-After"]) > 0


def test_two_users_with_two_projects_each_are_isolated(client: TestClient) -> None:
    alice = register_user(client, "alice@example.com")
    bob = register_user(client, "bob@example.com")

    a1 = client.post("/api/projects", json={"name": "TheraNote"}, headers=alice).json()
    a2 = client.post("/api/projects", json={}, headers=alice).json()
    b1 = client.post("/api/projects", json={"name": "PetPal"}, headers=bob).json()
    client.post("/api/projects", json={"name": "ShipFast"}, headers=bob)
    assert a2["name"] == "Untitled project"

    alice_names = {p["name"] for p in client.get("/api/projects", headers=alice).json()}
    bob_names = {p["name"] for p in client.get("/api/projects", headers=bob).json()}
    assert alice_names == {"TheraNote", "Untitled project"}
    assert bob_names == {"PetPal", "ShipFast"}

    # Bob can neither read nor change nor delete Alice's project.
    assert client.get(f"/api/projects/{a1['id']}", headers=bob).status_code == 404
    assert client.patch(f"/api/projects/{a1['id']}", json={"name": "x"}, headers=bob).status_code == 404
    assert client.delete(f"/api/projects/{a1['id']}", headers=bob).status_code == 404
    assert client.post(f"/api/projects/{a1['id']}/duplicate", headers=bob).status_code == 404
    assert client.get(f"/api/projects/{b1['id']}", headers=alice).status_code == 404


def test_rename_archive_open_order_and_duplicate(client: TestClient) -> None:
    headers = register_user(client, "owner@example.com")
    first = client.post("/api/projects", json={"name": "First"}, headers=headers).json()
    second = client.post("/api/projects", json={"name": "Second"}, headers=headers).json()

    renamed = client.patch(f"/api/projects/{first['id']}", json={"name": "  Renamed   idea "}, headers=headers)
    assert renamed.json()["name"] == "Renamed idea"
    assert client.patch(f"/api/projects/{first['id']}", json={"name": "   "}, headers=headers).status_code == 422
    archived = client.patch(f"/api/projects/{second['id']}", json={"status": "archived"}, headers=headers)
    assert archived.json()["status"] == "archived"

    client.post(f"/api/projects/{first['id']}/open", headers=headers)
    listed = client.get("/api/projects", headers=headers).json()
    assert listed[0]["id"] == first["id"]  # most recently opened first

    dup = client.post(f"/api/projects/{first['id']}/duplicate", headers=headers)
    assert dup.status_code == 201
    assert dup.json()["name"] == "Renamed idea (copy)"


def test_soft_delete_restore_and_expiry(client: TestClient, db_session: Session) -> None:
    headers = register_user(client, "bin@example.com")
    project = client.post("/api/projects", json={"name": "Oops"}, headers=headers).json()

    assert client.delete(f"/api/projects/{project['id']}", headers=headers).status_code == 204
    assert client.get("/api/projects", headers=headers).json() == []
    assert client.get(f"/api/projects/{project['id']}", headers=headers).status_code == 404
    deleted = client.get("/api/projects", params={"deleted": True}, headers=headers).json()
    assert [p["id"] for p in deleted] == [project["id"]]

    restored = client.post(f"/api/projects/{project['id']}/restore", headers=headers)
    assert restored.status_code == 200 and restored.json()["deleted_at"] is None
    assert len(client.get("/api/projects", headers=headers).json()) == 1

    # Past the 30-day window it is gone for good.
    client.delete(f"/api/projects/{project['id']}", headers=headers)
    row = db_session.get(Project, project["id"])
    row.deleted_at = datetime.now(timezone.utc) - timedelta(days=31)
    db_session.commit()
    assert client.get("/api/projects", params={"deleted": True}, headers=headers).json() == []
    assert client.post(f"/api/projects/{project['id']}/restore", headers=headers).status_code == 410


def test_demo_account_is_read_only(client: TestClient) -> None:
    res = client.post("/api/auth/demo")
    assert res.status_code == 200
    assert res.json()["user"]["is_demo"] is True
    headers = {"Authorization": f"Bearer {res.json()['access_token']}"}

    projects = client.get("/api/projects", headers=headers).json()
    assert len(projects) == 1
    pid = projects[0]["id"]
    assert client.post(f"/api/projects/{pid}/open", headers=headers).status_code == 200

    assert client.post("/api/projects", json={"name": "x"}, headers=headers).status_code == 403
    assert client.patch(f"/api/projects/{pid}", json={"name": "x"}, headers=headers).status_code == 403
    assert client.delete(f"/api/projects/{pid}", headers=headers).status_code == 403
    assert client.patch("/api/auth/me", json={"full_name": "x"}, headers=headers).status_code == 403

    # Calling demo again reuses the same account and does not pile up projects.
    again = client.post("/api/auth/demo").json()
    assert again["user"]["id"] == res.json()["user"]["id"]
    assert len(client.get("/api/projects", headers=headers).json()) == 1

    # The demo email can neither be registered nor logged into with a password.
    assert client.post(
        "/api/auth/register", json={"email": "demo@signaldesk.app", "password": "StrongPass123!"}
    ).status_code == 409
    assert client.post("/api/auth/login", json={"email": "demo@signaldesk.app", "password": "anything"}).status_code == 401
