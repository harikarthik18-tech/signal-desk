import asyncio
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Awaitable, Callable, Optional
from urllib.parse import urljoin

import httpx
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.logging import get_logger
from app.models.snapshot import Snapshot
from app.models.tracked_page import TrackedPage
from app.services.extractor import extract_and_hash, extract_readable_text
from app.services.rate_limiter import DomainRateLimiter
from app.services.robots import RobotsChecker
from app.services.url_guard import UnsafeURLError, validate_public_url

logger = get_logger(__name__)

_RETRYABLE_STATUS_CODES = frozenset({408, 429, 500, 502, 503, 504})


class FetchError(RuntimeError):
    """Raised when fetching a public URL fails."""


@dataclass(frozen=True)
class FetchResult:
    """Raw HTML fetched from a competitor page."""

    html: str
    status_code: int
    fetch_method: str
    final_url: str
    screenshot_bytes: Optional[bytes] = None
    screenshot_hash: Optional[str] = None


@dataclass(frozen=True)
class CollectionOutcome:
    """Outcome of collecting and storing a snapshot for a tracked page."""

    success: bool
    status: str
    warning: Optional[str]
    snapshot: Optional[Snapshot]
    kept_previous_snapshot: bool


PlaywrightFetcher = Callable[[str, str, int], Awaitable[FetchResult]]

_default_robots_checker = RobotsChecker()
_default_rate_limiter = DomainRateLimiter()


async def _fetch_once_safe_redirects(
    client: httpx.AsyncClient,
    url: str,
    *,
    max_redirects: int,
    max_bytes: int,
) -> FetchResult:
    current_url = url
    for _ in range(max_redirects + 1):
        await validate_public_url(current_url)
        response = await client.get(current_url, follow_redirects=False)

        if response.is_redirect and "location" in response.headers:
            current_url = urljoin(current_url, response.headers["location"])
            continue

        if len(response.content) > max_bytes:
            raise FetchError(f"Response exceeded maximum allowed size ({max_bytes} bytes).")

        return FetchResult(
            html=response.text,
            status_code=response.status_code,
            fetch_method="httpx",
            final_url=str(response.url),
        )

    raise FetchError(f"Exceeded maximum redirects ({max_redirects}).")


async def _default_playwright_fetch(
    url: str,
    user_agent: str,
    timeout_ms: int,
) -> FetchResult:
    """Optional Playwright headless browser fallback with SSRF route filtering."""
    from playwright.async_api import async_playwright

    await validate_public_url(url)

    async with async_playwright() as p:
        launch_kwargs = {"headless": True}
        chrome_path = Path("/usr/bin/google-chrome")
        try:
            browser = await p.chromium.launch(**launch_kwargs)
        except Exception:
            if chrome_path.exists():
                browser = await p.chromium.launch(
                    headless=True, executable_path=str(chrome_path)
                )
            else:
                raise

        try:
            context = await browser.new_context(user_agent=user_agent)
            page = await context.new_page()

            async def _guard_route(route) -> None:
                req_url = route.request.url
                if req_url.startswith(("http://", "https://")):
                    try:
                        await validate_public_url(req_url)
                    except UnsafeURLError:
                        await route.abort()
                        return
                await route.continue_()

            await page.route("**/*", _guard_route)
            response = await page.goto(url, wait_until="domcontentloaded", timeout=timeout_ms)
            status_code = response.status if response is not None else 200
            final_url = page.url
            await validate_public_url(final_url)
            html = await page.content()
            screenshot_bytes = None
            screenshot_hash = None
            try:
                screenshot_bytes = await page.screenshot(full_page=True)
                from app.services.screenshot import compute_average_hash

                screenshot_hash = compute_average_hash(screenshot_bytes)
            except Exception:
                screenshot_bytes = None
                screenshot_hash = None
            return FetchResult(
                html=html,
                status_code=status_code,
                fetch_method="playwright",
                final_url=final_url,
                screenshot_bytes=screenshot_bytes,
                screenshot_hash=screenshot_hash,
            )
        finally:
            await browser.close()


async def _fetch_with_fallbacks(
    url: str,
    *,
    settings: Settings,
    http_client: Optional[httpx.AsyncClient],
    robots_checker: RobotsChecker,
    rate_limiter: DomainRateLimiter,
    playwright_fetcher: Optional[PlaywrightFetcher],
) -> FetchResult:
    await validate_public_url(url)

    owns_client = http_client is None
    client = http_client or httpx.AsyncClient(
        timeout=settings.fetch_timeout_seconds,
        headers={"User-Agent": settings.fetcher_user_agent},
        follow_redirects=False,
    )

    try:
        robots_decision = await robots_checker.check(
            url, settings.fetcher_user_agent, client=client
        )
        if not robots_decision.allowed:
            raise PermissionError(robots_decision.reason or "Blocked by robots.txt")

        await rate_limiter.acquire(
            url,
            min_interval_seconds=max(
                settings.fetch_rate_limit_seconds,
                robots_decision.crawl_delay or 0.0,
            ),
        )

        last_error: Optional[str] = None
        should_try_playwright = False

        for attempt in range(settings.fetch_max_retries):
            try:
                result = await _fetch_once_safe_redirects(
                    client,
                    url,
                    max_redirects=settings.fetch_max_redirects,
                    max_bytes=settings.fetch_max_bytes,
                )
            except UnsafeURLError:
                raise
            except (httpx.TimeoutException, httpx.TransportError, FetchError) as exc:
                last_error = str(exc) or exc.__class__.__name__
                should_try_playwright = True
            else:
                if 200 <= result.status_code < 300:
                    if extract_readable_text(result.html):
                        return result
                    last_error = "Fetched page had no readable text content."
                    should_try_playwright = True
                    break

                last_error = f"HTTP {result.status_code}"
                if result.status_code in _RETRYABLE_STATUS_CODES:
                    should_try_playwright = True
                elif result.status_code in {403, 406}:
                    should_try_playwright = True
                    break
                else:
                    # Non-retryable 4xx (e.g. 404/410)
                    should_try_playwright = False
                    break

            if attempt < settings.fetch_max_retries - 1:
                delay = settings.fetch_backoff_base_seconds * (2**attempt)
                if delay > 0:
                    await asyncio.sleep(delay)

        if should_try_playwright and settings.playwright_fallback_enabled:
            pw_fn = playwright_fetcher or _default_playwright_fetch
            try:
                pw_result = await pw_fn(
                    url, settings.fetcher_user_agent, settings.playwright_timeout_ms
                )
                if 200 <= pw_result.status_code < 300 and extract_readable_text(pw_result.html):
                    return pw_result
                last_error = (
                    f"Playwright fallback returned HTTP {pw_result.status_code}"
                    if pw_result.status_code >= 400
                    else "Playwright fallback produced no readable text."
                )
            except UnsafeURLError:
                raise
            except Exception as exc:
                last_error = f"{last_error or 'HTTPX failed'}; Playwright fallback failed: {exc}"

        raise FetchError(last_error or "Failed to fetch page.")
    finally:
        if owns_client:
            await client.aclose()


def _has_existing_snapshot(db: Session, tracked_page_id: int) -> bool:
    count = db.scalar(
        select(func.count(Snapshot.id)).where(Snapshot.tracked_page_id == tracked_page_id)
    )
    return bool(count and count > 0)


async def collect_tracked_page(
    db: Session,
    tracked_page: TrackedPage,
    *,
    settings: Optional[Settings] = None,
    http_client: Optional[httpx.AsyncClient] = None,
    robots_checker: Optional[RobotsChecker] = None,
    rate_limiter: Optional[DomainRateLimiter] = None,
    playwright_fetcher: Optional[PlaywrightFetcher] = None,
) -> CollectionOutcome:
    """Fetch a tracked page with safety checks and fallbacks, storing a clean snapshot."""
    cfg = settings or get_settings()
    robots = robots_checker or _default_robots_checker
    limiter = rate_limiter or _default_rate_limiter
    now = datetime.now(timezone.utc)
    had_snapshot = _has_existing_snapshot(db, tracked_page.id)

    try:
        fetch_result = await _fetch_with_fallbacks(
            tracked_page.url,
            settings=cfg,
            http_client=http_client,
            robots_checker=robots,
            rate_limiter=limiter,
            playwright_fetcher=playwright_fetcher,
        )
    except UnsafeURLError as exc:
        warning = str(exc)
        tracked_page.last_status = "blocked_url"
        tracked_page.last_warning = warning
        tracked_page.last_checked_at = now
        db.commit()
        db.refresh(tracked_page)
        logger.warning(
            "Blocked unsafe URL during collection",
            extra={"page_id": tracked_page.id, "url": tracked_page.url, "warning": warning},
        )
        return CollectionOutcome(
            success=False,
            status="blocked_url",
            warning=warning,
            snapshot=None,
            kept_previous_snapshot=had_snapshot,
        )
    except PermissionError as exc:
        warning = str(exc)
        tracked_page.last_status = "blocked_robots"
        tracked_page.last_warning = warning
        tracked_page.last_checked_at = now
        db.commit()
        db.refresh(tracked_page)
        logger.info(
            "Skipped page disallowed by robots.txt",
            extra={"page_id": tracked_page.id, "url": tracked_page.url},
        )
        return CollectionOutcome(
            success=False,
            status="blocked_robots",
            warning=warning,
            snapshot=None,
            kept_previous_snapshot=had_snapshot,
        )
    except Exception as exc:
        warning = (
            f"Fetch failed ({exc}); kept last good snapshot."
            if had_snapshot
            else f"Fetch failed ({exc})."
        )
        tracked_page.last_status = "warning"
        tracked_page.last_warning = warning
        tracked_page.last_checked_at = now
        db.commit()
        db.refresh(tracked_page)
        logger.warning(
            "Page collection failed; previous snapshot preserved",
            extra={
                "page_id": tracked_page.id,
                "url": tracked_page.url,
                "kept_previous_snapshot": had_snapshot,
                "warning": warning,
            },
        )
        return CollectionOutcome(
            success=False,
            status="warning",
            warning=warning,
            snapshot=None,
            kept_previous_snapshot=had_snapshot,
        )

    clean_text, content_hash = extract_and_hash(fetch_result.html)
    screenshot_path = None
    screenshot_hash = getattr(fetch_result, "screenshot_hash", None)
    screenshot_bytes = getattr(fetch_result, "screenshot_bytes", None)
    if screenshot_bytes:
        try:
            from app.services.screenshot import compute_average_hash, save_screenshot

            if not screenshot_hash:
                screenshot_hash = compute_average_hash(screenshot_bytes)
            screenshot_path = save_screenshot(screenshot_bytes, tracked_page.id, settings=cfg)
        except Exception as exc:
            logger.warning(
                "Failed to persist screenshot",
                extra={"page_id": tracked_page.id, "error": str(exc)},
            )
            screenshot_path = None
    snapshot = Snapshot(
        user_id=tracked_page.user_id,
        tracked_page_id=tracked_page.id,
        content_text=clean_text,
        content_hash=content_hash,
        http_status=fetch_result.status_code,
        fetch_method=fetch_result.fetch_method,
        fetched_at=now,
        screenshot_path=screenshot_path,
        screenshot_hash=screenshot_hash,
    )
    db.add(snapshot)
    tracked_page.last_status = "ok"
    tracked_page.last_warning = None
    tracked_page.last_checked_at = now
    db.commit()
    db.refresh(snapshot)
    db.refresh(tracked_page)

    logger.info(
        "Snapshot stored",
        extra={
            "page_id": tracked_page.id,
            "snapshot_id": snapshot.id,
            "fetch_method": snapshot.fetch_method,
            "content_hash": snapshot.content_hash,
        },
    )
    return CollectionOutcome(
        success=True,
        status="ok",
        warning=None,
        snapshot=snapshot,
        kept_previous_snapshot=False,
    )
