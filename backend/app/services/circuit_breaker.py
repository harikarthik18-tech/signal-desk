from dataclasses import dataclass
from enum import Enum
import threading
import time
from typing import Callable, Dict, Optional, Tuple


class CircuitState(str, Enum):
    """Circuit breaker states."""

    CLOSED = "closed"
    OPEN = "open"
    HALF_OPEN = "half_open"


@dataclass(frozen=True)
class CircuitSnapshot:
    """Point-in-time status of a circuit breaker."""

    state: CircuitState
    failure_count: int
    opened_at: float | None


class CircuitBreaker:
    """Thread-safe circuit breaker protecting downstream AI inference calls."""

    def __init__(
        self,
        failure_threshold: int = 3,
        recovery_timeout_seconds: float = 30.0,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._failure_threshold = max(1, failure_threshold)
        self._recovery_timeout = max(0.0, recovery_timeout_seconds)
        self._clock = clock
        self._lock = threading.Lock()
        self._state = CircuitState.CLOSED
        self._failure_count = 0
        self._opened_at: float | None = None
        self._half_open_in_flight = False

    def allow_request(self) -> bool:
        """Return True if a call is allowed through the breaker right now."""
        with self._lock:
            if self._state == CircuitState.CLOSED:
                return True

            if self._state == CircuitState.OPEN:
                assert self._opened_at is not None
                if (self._clock() - self._opened_at) >= self._recovery_timeout:
                    self._state = CircuitState.HALF_OPEN
                    self._half_open_in_flight = True
                    return True
                return False

            # HALF_OPEN: permit only one probe call at a time
            if not self._half_open_in_flight:
                self._half_open_in_flight = True
                return True
            return False

    def record_success(self) -> None:
        """Reset failure counters and close the circuit."""
        with self._lock:
            self._state = CircuitState.CLOSED
            self._failure_count = 0
            self._opened_at = None
            self._half_open_in_flight = False

    def record_failure(self) -> None:
        """Record a failure and open the circuit once threshold is reached."""
        with self._lock:
            self._half_open_in_flight = False
            if self._state == CircuitState.HALF_OPEN:
                self._state = CircuitState.OPEN
                self._opened_at = self._clock()
                self._failure_count = self._failure_threshold
                return

            self._failure_count += 1
            if self._failure_count >= self._failure_threshold:
                self._state = CircuitState.OPEN
                self._opened_at = self._clock()

    def snapshot(self) -> CircuitSnapshot:
        """Return current circuit breaker state."""
        with self._lock:
            return CircuitSnapshot(
                state=self._state,
                failure_count=self._failure_count,
                opened_at=self._opened_at,
            )

    def reset(self) -> None:
        """Reset the circuit breaker to CLOSED."""
        with self._lock:
            self._state = CircuitState.CLOSED
            self._failure_count = 0
            self._opened_at = None
            self._half_open_in_flight = False

    @property
    def failure_threshold(self) -> int:
        with self._lock:
            return self._failure_threshold

    @property
    def recovery_timeout_seconds(self) -> float:
        with self._lock:
            return self._recovery_timeout

    def configure(
        self,
        failure_threshold: Optional[int] = None,
        recovery_timeout_seconds: Optional[float] = None,
    ) -> None:
        """Update threshold/recovery (e.g. from Settings) thread-safely."""
        with self._lock:
            if failure_threshold is not None:
                self._failure_threshold = max(1, int(failure_threshold))
            if recovery_timeout_seconds is not None:
                self._recovery_timeout = max(0.0, float(recovery_timeout_seconds))


# Registry key: (purpose, base_url, model). Purpose separates e.g. "analysis"
# from "chat" so chat traffic gets its own breakers per (base_url, model).
BreakerKey = Tuple[str, str, str]


def _normalize_base_url(base_url: str) -> str:
    return (base_url or "").rstrip("/")


class CircuitBreakerRegistry:
    """Thread-safe registry of per-model circuit breakers.

    Keyed by (purpose, base_url, model) so a failing primary model does not
    block a distinct secondary model/endpoint. ``get``/``get_or_create``
    optionally (re)configure the breaker from caller-supplied settings
    (failure threshold / recovery timeout) so env config is honoured
    instead of relying on constructor defaults.
    """

    def __init__(
        self,
        failure_threshold: int = 3,
        recovery_timeout_seconds: float = 30.0,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._default_failure_threshold = max(1, failure_threshold)
        self._default_recovery_timeout = max(0.0, recovery_timeout_seconds)
        self._clock = clock
        self._lock = threading.Lock()
        self._breakers: Dict[BreakerKey, CircuitBreaker] = {}

    @staticmethod
    def make_key(base_url: str, model: str, *, purpose: str = "analysis") -> BreakerKey:
        return (purpose or "analysis", _normalize_base_url(base_url), model or "")

    def get_or_create(
        self,
        base_url: str,
        model: str,
        *,
        purpose: str = "analysis",
        failure_threshold: Optional[int] = None,
        recovery_timeout_seconds: Optional[float] = None,
    ) -> CircuitBreaker:
        key = self.make_key(base_url, model, purpose=purpose)
        with self._lock:
            breaker = self._breakers.get(key)
            if breaker is None:
                breaker = CircuitBreaker(
                    failure_threshold=(
                        failure_threshold
                        if failure_threshold is not None
                        else self._default_failure_threshold
                    ),
                    recovery_timeout_seconds=(
                        recovery_timeout_seconds
                        if recovery_timeout_seconds is not None
                        else self._default_recovery_timeout
                    ),
                    clock=self._clock,
                )
                self._breakers[key] = breaker
                return breaker
        # Existing breaker: apply any explicitly supplied config.
        if failure_threshold is not None or recovery_timeout_seconds is not None:
            breaker.configure(failure_threshold, recovery_timeout_seconds)
        return breaker

    # Short alias.
    def get(
        self,
        base_url: str,
        model: str,
        *,
        purpose: str = "analysis",
        failure_threshold: Optional[int] = None,
        recovery_timeout_seconds: Optional[float] = None,
    ) -> CircuitBreaker:
        return self.get_or_create(
            base_url,
            model,
            purpose=purpose,
            failure_threshold=failure_threshold,
            recovery_timeout_seconds=recovery_timeout_seconds,
        )

    def seed(self, base_url: str, model: str, breaker: CircuitBreaker, *, purpose: str = "analysis") -> CircuitBreaker:
        """Register an existing breaker (e.g. caller-injected) under a key."""
        key = self.make_key(base_url, model, purpose=purpose)
        with self._lock:
            self._breakers[key] = breaker
        return breaker

    def peek(self, base_url: str, model: str, *, purpose: str = "analysis") -> Optional[CircuitBreaker]:
        key = self.make_key(base_url, model, purpose=purpose)
        with self._lock:
            return self._breakers.get(key)

    def snapshot_all(self) -> Dict[BreakerKey, CircuitSnapshot]:
        with self._lock:
            items = list(self._breakers.items())
        return {key: breaker.snapshot() for key, breaker in items}

    def breakers(self) -> Dict[BreakerKey, CircuitBreaker]:
        with self._lock:
            return dict(self._breakers)

    def reset(
        self,
        base_url: Optional[str] = None,
        model: Optional[str] = None,
        *,
        purpose: str = "analysis",
    ) -> None:
        if base_url is not None and model is not None:
            breaker = self.peek(base_url, model, purpose=purpose)
            if breaker is not None:
                breaker.reset()
            return
        for breaker in self.breakers().values():
            breaker.reset()

    def reset_all(self) -> None:
        self.reset()

    def clear(self) -> None:
        with self._lock:
            self._breakers.clear()

    def __len__(self) -> int:
        with self._lock:
            return len(self._breakers)

    def __contains__(self, key: object) -> bool:
        with self._lock:
            return key in self._breakers
