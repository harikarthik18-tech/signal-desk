from dataclasses import dataclass
from enum import Enum
import threading
import time
from typing import Callable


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
