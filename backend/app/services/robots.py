import asyncio
import time
from dataclasses import dataclass
from typing import Dict, Optional, Tuple
from urllib.parse import urljoin, urlparse
from urllib.robotparser import RobotFileParser

import httpx

from app.services.url_guard import UnsafeURLError, validate_public_url


@dataclass(frozen=True)
class RobotsDecision:
    """Result of checking robots.txt for a target URL."""

    allowed: bool
    crawl_delay: Optional[float] = None
    reason: Optional[str] = None


@dataclass
class _CachedRobots:
    parser: Optional[RobotFileParser]
    allow_all: bool
    expires_at: float


class RobotsChecker:
    """Fetches, parses, and caches robots.txt rules per origin with SSRF checks."""

    def __init__(
        self,
        ttl_seconds: int = 3600,
        timeout_seconds: float = 10.0,
        fail_closed: bool = True,
    ) -> None:
        self._ttl_seconds = ttl_seconds
        self._timeout_seconds = timeout_seconds
        # Fail-closed (default): transient robots.txt errors deny crawling
        # for the cache TTL instead of optimistically allowing it.
        self._fail_closed = fail_closed
        self._cache: Dict[str, _CachedRobots] = {}
        self._locks: Dict[str, asyncio.Lock] = {}

    def clear_cache(self) -> None:
        """Clear cached robots.txt entries."""
        self._cache.clear()

    async def check(
        self,
        url: str,
        user_agent: str,
        client: Optional[httpx.AsyncClient] = None,
    ) -> RobotsDecision:
        """Return whether fetching `url` is allowed by the origin's robots.txt."""
        parsed = urlparse(url)
        origin = f"{parsed.scheme.lower()}://{parsed.netloc.lower()}"
        lock = self._locks.setdefault(origin, asyncio.Lock())

        async with lock:
            now = time.monotonic()
            cached = self._cache.get(origin)
            if cached is None or cached.expires_at <= now:
                cached = await self._fetch_and_parse(origin, user_agent, client)
                self._cache[origin] = cached

        if cached.allow_all or cached.parser is None:
            return RobotsDecision(allowed=True)

        allowed = cached.parser.can_fetch(user_agent, url)
        delay = cached.parser.crawl_delay(user_agent)
        crawl_delay = float(delay) if delay is not None else None
        if not allowed:
            return RobotsDecision(
                allowed=False,
                crawl_delay=crawl_delay,
                reason="Blocked by robots.txt",
            )
        return RobotsDecision(allowed=True, crawl_delay=crawl_delay)

    async def _fetch_and_parse(
        self,
        origin: str,
        user_agent: str,
        external_client: Optional[httpx.AsyncClient],
    ) -> _CachedRobots:
        robots_url = f"{origin}/robots.txt"
        expires_at = time.monotonic() + self._ttl_seconds

        owns_client = external_client is None
        client = external_client or httpx.AsyncClient(
            timeout=self._timeout_seconds,
            headers={"User-Agent": user_agent},
            follow_redirects=False,
        )

        try:
            response = await self._safe_get_robots(client, robots_url)
        except UnsafeURLError:
            raise
        except Exception:
            # Transient error fetching robots.txt. Fail-closed by default:
            # deny crawling and cache that denial for the full TTL so a
            # struggling origin is not hammered / scraped optimistically.
            if self._fail_closed:
                return self._disallow_all(expires_at)
            return _CachedRobots(parser=None, allow_all=True, expires_at=time.monotonic() + 60)
        finally:
            if owns_client:
                await client.aclose()

        if response is None:
            # E.g. redirect loop with no final response: treat like a
            # transient failure rather than assuming permission.
            if self._fail_closed:
                return self._disallow_all(expires_at)
            return _CachedRobots(parser=None, allow_all=True, expires_at=time.monotonic() + 60)

        if response.status_code in {401, 403} or response.status_code >= 500 or response.status_code == 429:
            # RFC 9309: 401/403/5xx (and 429 rate-limiting) disallow crawl.
            if self._fail_closed:
                return self._disallow_all(expires_at)
            if response.status_code in {401, 403}:
                return self._disallow_all(expires_at)
            return _CachedRobots(parser=None, allow_all=True, expires_at=time.monotonic() + 60)

        if response.status_code == 404 or response.status_code == 410:
            return _CachedRobots(parser=None, allow_all=True, expires_at=expires_at)

        if 200 <= response.status_code < 300:
            rp = RobotFileParser()
            rp.parse(response.text.splitlines())
            return _CachedRobots(parser=rp, allow_all=False, expires_at=expires_at)

        # Other 4xx: RFC 9309 says crawlers may assume no restrictions.
        # Anything else unexpected fails closed when enabled.
        if self._fail_closed and response.status_code >= 400:
            return self._disallow_all(expires_at)
        if self._fail_closed and not (200 <= response.status_code < 300):
            return self._disallow_all(expires_at)
        return _CachedRobots(parser=None, allow_all=True, expires_at=expires_at)

    @staticmethod
    def _disallow_all(expires_at: float) -> _CachedRobots:
        rp = RobotFileParser()
        rp.parse(["User-agent: *", "Disallow: /"])
        return _CachedRobots(parser=rp, allow_all=False, expires_at=expires_at)

    async def _safe_get_robots(
        self,
        client: httpx.AsyncClient,
        url: str,
        max_redirects: int = 3,
    ) -> Optional[httpx.Response]:
        current_url = url
        for _ in range(max_redirects + 1):
            await validate_public_url(current_url)
            response = await client.get(current_url, follow_redirects=False)
            if response.is_redirect and "location" in response.headers:
                current_url = urljoin(current_url, response.headers["location"])
                continue
            return response
        return None
