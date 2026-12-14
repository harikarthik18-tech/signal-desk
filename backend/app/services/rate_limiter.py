import asyncio
import time
from typing import Callable, Dict, Optional
from urllib.parse import urlparse


class DomainRateLimiter:
    """Enforces a minimum delay between requests to the same domain."""

    def __init__(
        self,
        default_interval_seconds: float = 1.0,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._default_interval = max(0.0, default_interval_seconds)
        self._clock = clock
        self._last_request_at: Dict[str, float] = {}
        self._locks: Dict[str, asyncio.Lock] = {}

    def reset(self) -> None:
        """Reset recorded domain timestamps."""
        self._last_request_at.clear()

    async def acquire(self, url: str, min_interval_seconds: Optional[float] = None) -> float:
        """Wait if necessary so requests to the same host honor the rate limit.

        Returns the number of seconds slept.
        """
        domain = (urlparse(url).netloc or "").lower()
        interval = (
            self._default_interval
            if min_interval_seconds is None
            else max(self._default_interval, min_interval_seconds)
        )
        lock = self._locks.setdefault(domain, asyncio.Lock())

        slept = 0.0
        async with lock:
            now = self._clock()
            last = self._last_request_at.get(domain)
            if last is not None and interval > 0:
                elapsed = now - last
                if elapsed < interval:
                    slept = interval - elapsed
                    await asyncio.sleep(slept)
            self._last_request_at[domain] = self._clock()
        return slept
