import threading
import time
import uuid
from typing import Dict, Optional, Tuple

import redis

from app.core.config import get_settings
from app.core.logging import get_logger

logger = get_logger(__name__)

_RELEASE_LUA = """
if redis.call("get", KEYS[1]) == ARGV[1] then
    return redis.call("del", KEYS[1])
else
    return 0
end
"""


class ScanLockManager:
    """Duplicate-scan protection using Redis SET NX EX with an in-memory fallback."""

    def __init__(self, redis_url: Optional[str] = None, ttl_seconds: Optional[int] = None) -> None:
        settings = get_settings()
        self._redis_url = redis_url or settings.resolved_redis_url()
        self._ttl_seconds = ttl_seconds or settings.scan_lock_ttl_seconds
        self._local_lock = threading.Lock()
        self._local_locks: Dict[str, Tuple[str, float]] = {}

    def _key(self, page_id: int) -> str:
        return f"signaldesk:scan_lock:page:{page_id}"

    def _get_redis_client(self) -> Optional[redis.Redis]:
        try:
            client = redis.Redis.from_url(
                self._redis_url,
                socket_connect_timeout=2.0,
                socket_timeout=2.0,
                decode_responses=True,
            )
            client.ping()
            return client
        except Exception:
            return None

    def acquire_page_lock(self, page_id: int) -> Optional[str]:
        """Attempt to acquire an exclusive scan lock for `page_id`.

        Returns a lock token if acquired, or None if a scan is already in progress.
        """
        key = self._key(page_id)
        token = str(uuid.uuid4())
        client = self._get_redis_client()
        if client is not None:
            try:
                acquired = client.set(key, token, nx=True, ex=self._ttl_seconds)
                return token if acquired else None
            except Exception as exc:
                logger.warning("Redis lock acquire failed; falling back to local lock", extra={"error": str(exc)})
            finally:
                client.close()

        now = time.monotonic()
        with self._local_lock:
            existing = self._local_locks.get(key)
            if existing is not None and existing[1] > now:
                return None
            self._local_locks[key] = (token, now + self._ttl_seconds)
            return token

    def release_page_lock(self, page_id: int, token: Optional[str]) -> bool:
        """Release the exclusive scan lock only if `token` matches the holder."""
        if not token:
            return False
        key = self._key(page_id)
        client = self._get_redis_client()
        if client is not None:
            try:
                released = client.eval(_RELEASE_LUA, 1, key, token)
                return bool(released)
            except Exception as exc:
                logger.warning("Redis lock release failed", extra={"error": str(exc)})
            finally:
                client.close()

        with self._local_lock:
            existing = self._local_locks.get(key)
            if existing is not None and existing[0] == token:
                del self._local_locks[key]
                return True
            return False

    def clear_local_locks(self) -> None:
        """Clear local fallback locks (useful for test isolation)."""
        with self._local_lock:
            self._local_locks.clear()


scan_lock_manager = ScanLockManager()
