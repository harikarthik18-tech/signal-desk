import json
from typing import Any, Optional

import redis

from app.core.config import get_settings
from app.core.logging import get_logger
from app.core.metrics import CACHE_EVENTS_TOTAL

logger = get_logger(__name__)


class CacheClient:
    """Redis JSON cache with automatic fallback to PostgreSQL when Redis is down."""

    def __init__(self, redis_url: Optional[str] = None) -> None:
        settings = get_settings()
        self._redis_url = redis_url or settings.redis_url
        self._default_ttl = settings.redis_cache_ttl_seconds

    def _client(self) -> redis.Redis:
        return redis.Redis.from_url(
            self._redis_url,
            socket_connect_timeout=0.5,
            socket_timeout=0.5,
            decode_responses=True,
        )

    def ping(self) -> bool:
        try:
            client = self._client()
            ok = bool(client.ping())
            client.close()
            return ok
        except Exception:
            return False

    def get_json(self, key: str) -> Optional[Any]:
        try:
            client = self._client()
            raw = client.get(key)
            client.close()
        except Exception as exc:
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
        ttl = ttl_seconds or self._default_ttl
        try:
            client = self._client()
            client.set(key, json.dumps(value, default=str), ex=ttl)
            client.close()
            return True
        except Exception as exc:
            CACHE_EVENTS_TOTAL.labels(event="write_skip").inc()
            logger.warning(
                "Redis cache unavailable on set; continuing without cache",
                extra={"key": key, "error": str(exc)},
            )
            return False

    def delete(self, *keys: str) -> None:
        if not keys:
            return
        try:
            client = self._client()
            client.delete(*keys)
            client.close()
        except Exception:
            pass


cache_client = CacheClient()


def invalidate_user_cache(user_id: int) -> None:
    """Invalidate cached dashboard and competitors views for a user."""
    cache_client.delete(
        f"signaldesk:cache:dashboard:{user_id}",
        f"signaldesk:cache:competitors:{user_id}",
    )
