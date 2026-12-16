import json
import time
from typing import Any, Optional

import redis

from app.core.config import get_settings
from app.core.logging import get_logger
from app.core.metrics import CACHE_EVENTS_TOTAL

logger = get_logger(__name__)

_COOLDOWN_SECONDS = 15.0


class CacheClient:
    """Redis JSON cache with connection pooling and automatic DB fallback."""

    def __init__(self, redis_url: Optional[str] = None) -> None:
        settings = get_settings()
        self._redis_url = redis_url or settings.resolved_redis_url()
        self._default_ttl = settings.redis_cache_ttl_seconds
        self._pool: Optional[redis.ConnectionPool] = None
        self._down_until = 0.0

    def _client(self) -> redis.Redis:
        if self._pool is None:
            self._pool = redis.ConnectionPool.from_url(
                self._redis_url,
                socket_connect_timeout=1.5,
                socket_timeout=1.5,
                decode_responses=True,
                max_connections=16,
            )
        return redis.Redis(connection_pool=self._pool)

    def _is_in_cooldown(self) -> bool:
        return time.monotonic() < self._down_until

    def _mark_down(self) -> None:
        self._down_until = time.monotonic() + _COOLDOWN_SECONDS

    def ping(self) -> bool:
        try:
            ok = bool(self._client().ping())
            self._down_until = 0.0
            return ok
        except Exception:
            self._mark_down()
            return False

    def get_json(self, key: str) -> Optional[Any]:
        if self._is_in_cooldown():
            CACHE_EVENTS_TOTAL.labels(event="fallback_db").inc()
            return None
        try:
            raw = self._client().get(key)
        except Exception as exc:
            self._mark_down()
            CACHE_EVENTS_TOTAL.labels(event="fallback_db").inc()
            logger.warning(
                "Redis cache unavailable on get; falling back to database",
                extra={"key": key, "error": str(exc)},
            )
            return None

        if raw is None:
            CACHE_EVENTS_TOTAL.labels(event="miss").inc()
            return None

        CACHE_EVENTS_TOTAL.labels(event="hit").inc()
        try:
            return json.loads(raw)
        except ValueError:
            return None

    def set_json(self, key: str, value: Any, ttl_seconds: Optional[int] = None) -> bool:
        if self._is_in_cooldown():
            CACHE_EVENTS_TOTAL.labels(event="write_skip").inc()
            return False
        ttl = ttl_seconds or self._default_ttl
        try:
            self._client().set(key, json.dumps(value, default=str), ex=ttl)
            return True
        except Exception as exc:
            self._mark_down()
            CACHE_EVENTS_TOTAL.labels(event="write_skip").inc()
            logger.warning(
                "Redis cache unavailable on set; continuing without cache",
                extra={"key": key, "error": str(exc)},
            )
            return False

    def delete(self, *keys: str) -> None:
        if not keys or self._is_in_cooldown():
            return
        try:
            self._client().delete(*keys)
        except Exception:
            self._mark_down()


cache_client = CacheClient()


def invalidate_user_cache(user_id: int) -> None:
    """Invalidate cached dashboard and competitors views for a user."""
    cache_client.delete(
        f"signaldesk:cache:dashboard:{user_id}",
        f"signaldesk:cache:competitors:{user_id}",
    )
