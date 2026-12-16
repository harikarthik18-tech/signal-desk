from app.services.circuit_breaker import CircuitBreaker, CircuitState
from app.services.evidence_verifier import verify_evidence_quote


def test_verify_evidence_quote_normalizes_whitespace() -> None:
    new_snap = "Acme Pricing\nPro Plan:\n  $49/month   per seat\nSSO included"
    result = verify_evidence_quote(
        "Pro Plan: $49/month per seat",
        new_snapshot_text=new_snap,
    )
    assert result.is_verified is True
    assert result.matched_source == "new_snapshot"


def test_verify_evidence_quote_checks_old_snapshot_for_removed_content() -> None:
    old_snap = "Starter Plan: $19/month\nLegacy Free Tier"
    new_snap = "Starter Plan: $29/month"

    removed_result = verify_evidence_quote(
        "Legacy Free Tier",
        new_snapshot_text=new_snap,
        old_snapshot_text=old_snap,
        has_removed_content=True,
    )
    assert removed_result.is_verified is True
    assert removed_result.matched_source == "old_snapshot"


def test_verify_evidence_quote_marks_fake_quote_unverified() -> None:
    result = verify_evidence_quote(
        "50% lifetime discount for all startups",
        new_snapshot_text="Pro Plan: $49/month per seat",
        old_snapshot_text="Pro Plan: $29/month per seat",
        has_removed_content=True,
    )
    assert result.is_verified is False
    assert result.matched_source is None


def test_circuit_breaker_opens_and_recovers() -> None:
    now = {"t": 100.0}
    breaker = CircuitBreaker(
        failure_threshold=2,
        recovery_timeout_seconds=10.0,
        clock=lambda: now["t"],
    )

    assert breaker.allow_request() is True
    breaker.record_failure()
    assert breaker.snapshot().state == CircuitState.CLOSED
    assert breaker.allow_request() is True
    breaker.record_failure()

    # Threshold reached -> OPEN
    assert breaker.snapshot().state == CircuitState.OPEN
    assert breaker.allow_request() is False

    # Advance past recovery timeout -> HALF_OPEN allows one probe
    now["t"] += 11.0
    assert breaker.allow_request() is True
    assert breaker.snapshot().state == CircuitState.HALF_OPEN
    assert breaker.allow_request() is False

    # Probe succeeds -> CLOSED
    breaker.record_success()
    assert breaker.snapshot().state == CircuitState.CLOSED
    assert breaker.allow_request() is True
