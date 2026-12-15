import asyncio
import socket
from typing import List

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.models.competitor import Competitor
from app.models.snapshot import Snapshot
from app.models.tracked_page import TrackedPage
from app.models.user import User
from app.services.collector import FetchResult, collect_tracked_page
from app.services.rate_limiter import DomainRateLimiter
from app.services.robots import RobotsChecker
from tests.conftest import register_user


@pytest.fixture(autouse=True)
def mock_public_dns(monkeypatch) -> None:
    """Resolve test hostnames to a public IP unless overridden in a specific test."""

    def fake_getaddrinfo(host, port, *args, **kwargs):
        if host in {"localhost", "127.0.0.1", "169.254.169.254"}:
            ip = "127.0.0.1" if host == "localhost" else host
            return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (ip, port))]
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", port))]

    monkeypatch.setattr(socket, "getaddrinfo", fake_getaddrinfo)


def _create_user_and_page(db: Session, url: str = "https://acme.example/pricing") -> TrackedPage:
    user = User(email="collector@example.com", hashed_password="x", full_name="Collector")
    db.add(user)
    db.flush()
    comp = Competitor(user_id=user.id, name="Acme", domain="acme.example")
    db.add(comp)
    db.flush()
    page = TrackedPage(user_id=user.id, competitor_id=comp.id, url=url, page_type="pricing")
    db.add(page)
    db.commit()
    db.refresh(page)
    return page


def _fast_settings(*, playwright_enabled: bool = False) -> Settings:
    return Settings(
        fetch_max_retries=3,
        fetch_backoff_base_seconds=0.0,
        fetch_rate_limit_seconds=0.0,
        playwright_fallback_enabled=playwright_enabled,
    )


def test_collect_saves_clean_snapshot_and_broken_url_keeps_old_snapshot(
    db_session: Session,
) -> None:
    page = _create_user_and_page(db_session, "https://acme.example/pricing")
    state = {"broken": False}

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/robots.txt":
            return httpx.Response(404)
        if state["broken"]:
            return httpx.Response(503, text="Service Unavailable")
        return httpx.Response(
            200,
            text=(
                "<html><body><nav>Menu</nav>"
                "<main><h1>Acme Pro</h1><p>$29/mo</p></main>"
                "<footer>Footer</footer></body></html>"
            ),
        )

    transport = httpx.MockTransport(handler)
    robots = RobotsChecker()
    limiter = DomainRateLimiter(default_interval_seconds=0.0)

    async def run() -> None:
        async with httpx.AsyncClient(transport=transport) as client:
            first = await collect_tracked_page(
                db_session,
                page,
                settings=_fast_settings(playwright_enabled=False),
                http_client=client,
                robots_checker=robots,
                rate_limiter=limiter,
            )
            assert first.success is True
            assert first.status == "ok"
            assert first.snapshot is not None
            assert first.snapshot.content_text == "Acme Pro\n$29/mo"
            assert first.snapshot.fetch_method == "httpx"

            state["broken"] = True
            second = await collect_tracked_page(
                db_session,
                page,
                settings=_fast_settings(playwright_enabled=False),
                http_client=client,
                robots_checker=robots,
                rate_limiter=limiter,
            )
            assert second.success is False
            assert second.status == "warning"
            assert second.kept_previous_snapshot is True
            assert second.snapshot is None
            assert second.warning is not None
            assert "kept last good snapshot" in second.warning

    asyncio.run(run())

    snapshots = db_session.query(Snapshot).filter(Snapshot.tracked_page_id == page.id).all()
    assert len(snapshots) == 1
    assert snapshots[0].content_text == "Acme Pro\n$29/mo"
    db_session.refresh(page)
    assert page.last_status == "warning"
    assert page.last_warning is not None


def test_redirect_to_metadata_ip_is_blocked(db_session: Session) -> None:
    page = _create_user_and_page(db_session, "https://acme.example/redirect-trap")
    requested_urls: List[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requested_urls.append(str(request.url))
        if request.url.path == "/robots.txt":
            return httpx.Response(404)
        return httpx.Response(
            302,
            headers={"Location": "http://169.254.169.254/latest/meta-data/"},
        )

    transport = httpx.MockTransport(handler)

    async def run() -> None:
        async with httpx.AsyncClient(transport=transport) as client:
            outcome = await collect_tracked_page(
                db_session,
                page,
                settings=_fast_settings(),
                http_client=client,
                robots_checker=RobotsChecker(),
                rate_limiter=DomainRateLimiter(default_interval_seconds=0.0),
            )
            assert outcome.success is False
            assert outcome.status == "blocked_url"
            assert outcome.warning is not None

    asyncio.run(run())
    assert all("169.254.169.254" not in u for u in requested_urls)


def test_robots_txt_disallow_blocks_fetch(db_session: Session) -> None:
    page = _create_user_and_page(db_session, "https://acme.example/private-pricing")
    fetched_pricing = {"called": False}

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/robots.txt":
            return httpx.Response(200, text="User-agent: *\nDisallow: /private-pricing\n")
        fetched_pricing["called"] = True
        return httpx.Response(200, text="<p>Should not be fetched</p>")

    transport = httpx.MockTransport(handler)

    async def run() -> None:
        async with httpx.AsyncClient(transport=transport) as client:
            outcome = await collect_tracked_page(
                db_session,
                page,
                settings=_fast_settings(),
                http_client=client,
                robots_checker=RobotsChecker(),
                rate_limiter=DomainRateLimiter(default_interval_seconds=0.0),
            )
            assert outcome.success is False
            assert outcome.status == "blocked_robots"
            assert outcome.warning == "Blocked by robots.txt"

    asyncio.run(run())
    assert fetched_pricing["called"] is False


def test_exponential_backoff_retries_and_playwright_fallback(db_session: Session) -> None:
    page = _create_user_and_page(db_session, "https://acme.example/spa-pricing")
    attempts = {"count": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/robots.txt":
            return httpx.Response(404)
        attempts["count"] += 1
        return httpx.Response(503, text="Temporarily overloaded")

    async def fake_playwright(url: str, user_agent: str, timeout_ms: int) -> FetchResult:
        return FetchResult(
            html="<html><body><main><h1>JS Rendered Plan</h1><p>$99/mo</p></main></body></html>",
            status_code=200,
            fetch_method="playwright",
            final_url=url,
        )

    transport = httpx.MockTransport(handler)

    async def run() -> None:
        async with httpx.AsyncClient(transport=transport) as client:
            outcome = await collect_tracked_page(
                db_session,
                page,
                settings=_fast_settings(playwright_enabled=True),
                http_client=client,
                robots_checker=RobotsChecker(),
                rate_limiter=DomainRateLimiter(default_interval_seconds=0.0),
                playwright_fetcher=fake_playwright,
            )
            assert outcome.success is True
            assert outcome.snapshot is not None
            assert outcome.snapshot.fetch_method == "playwright"
            assert "JS Rendered Plan" in outcome.snapshot.content_text

    asyncio.run(run())
    assert attempts["count"] == 3


def test_domain_rate_limiter_enforces_delay() -> None:
    limiter = DomainRateLimiter(default_interval_seconds=0.05)

    async def run() -> tuple[float, float]:
        first_sleep = await limiter.acquire("https://acme.example/a")
        second_sleep = await limiter.acquire("https://acme.example/b")
        return first_sleep, second_sleep

    first_sleep, second_sleep = asyncio.run(run())
    assert first_sleep == 0.0
    assert second_sleep > 0.0


def test_collection_endpoints_enforce_user_isolation(
    client: TestClient, monkeypatch
) -> None:
    user_a = register_user(client, "owner@example.com")
    user_b = register_user(client, "other@example.com")

    comp = client.post(
        "/api/competitors",
        json={"name": "Rival", "domain": "rival.example"},
        headers=user_a,
    ).json()
    page = client.post(
        f"/api/competitors/{comp['id']}/pages",
        json={"url": "https://rival.example/pricing"},
        headers=user_a,
    ).json()

    async def fake_collect(db, tracked_page):
        snap = Snapshot(
            user_id=tracked_page.user_id,
            tracked_page_id=tracked_page.id,
            content_text="Rival Starter $19",
            content_hash="a" * 64,
            http_status=200,
            fetch_method="httpx",
        )
        db.add(snap)
        tracked_page.last_status = "ok"
        db.commit()
        db.refresh(snap)
        from app.services.collector import CollectionOutcome

        return CollectionOutcome(
            success=True,
            status="ok",
            warning=None,
            snapshot=snap,
            kept_previous_snapshot=False,
        )

    monkeypatch.setattr("app.api.routes.collection.collect_tracked_page", fake_collect)

    collect_res = client.post(f"/api/pages/{page['id']}/collect", headers=user_a)
    assert collect_res.status_code == 200
    snap_id = collect_res.json()["snapshot"]["id"]

    # Owner can view snapshots
    list_res = client.get(f"/api/pages/{page['id']}/snapshots", headers=user_a)
    assert list_res.status_code == 200
    assert len(list_res.json()) == 1

    # Second user cannot trigger collection or view snapshots
    assert client.post(f"/api/pages/{page['id']}/collect", headers=user_b).status_code == 404
    assert client.get(f"/api/pages/{page['id']}/snapshots", headers=user_b).status_code == 404
    assert client.get(f"/api/snapshots/{snap_id}", headers=user_b).status_code == 404
