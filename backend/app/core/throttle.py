"""In-process login throttling: too many failed attempts lock an email+IP pair briefly.

Kept in memory on purpose (no Redis in this deployment). With one API
instance that is exact; with several it still slows brute force per instance.
"""

import threading
import time
from collections import defaultdict, deque
from typing import Deque, Dict, Tuple

MAX_FAILURES = 5
WINDOW_SECONDS = 15 * 60

_lock = threading.Lock()
_failures: Dict[Tuple[str, str], Deque[float]] = defaultdict(deque)


def _prune(bucket: Deque[float], now: float) -> None:
    while bucket and now - bucket[0] > WINDOW_SECONDS:
        bucket.popleft()


def retry_after_seconds(ip: str, email: str) -> int:
    """Seconds until this pair may try again; 0 when it is not locked."""
    now = time.monotonic()
    with _lock:
        bucket = _failures.get((ip, email))
        if not bucket:
            return 0
        _prune(bucket, now)
        if len(bucket) < MAX_FAILURES:
            return 0
        return max(1, int(WINDOW_SECONDS - (now - bucket[0])))


def record_failure(ip: str, email: str) -> None:
    now = time.monotonic()
    with _lock:
        bucket = _failures[(ip, email)]
        _prune(bucket, now)
        bucket.append(now)


def clear(ip: str, email: str) -> None:
    with _lock:
        _failures.pop((ip, email), None)


def reset_all() -> None:
    """Test helper."""
    with _lock:
        _failures.clear()
