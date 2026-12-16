from fastapi import Response
from prometheus_client import CONTENT_TYPE_LATEST, Counter, Gauge, Histogram, generate_latest

HTTP_REQUESTS_TOTAL = Counter(
    "signaldesk_http_requests_total",
    "Total HTTP requests served by SignalDesk API",
    ["method", "path", "status_code"],
)

HTTP_REQUEST_DURATION_SECONDS = Histogram(
    "signaldesk_http_request_duration_seconds",
    "HTTP request latency in seconds",
    ["method", "path"],
)

CACHE_EVENTS_TOTAL = Counter(
    "signaldesk_cache_events_total",
    "Redis cache hits, misses, and fallback events",
    ["event"],
)

OLLAMA_REQUESTS_TOTAL = Counter(
    "signaldesk_ollama_requests_total",
    "Total Ollama requests by model and outcome",
    ["model", "outcome"],
)

OLLAMA_REQUEST_DURATION_SECONDS = Histogram(
    "signaldesk_ollama_request_duration_seconds",
    "Ollama request latency in seconds by model and outcome",
    ["model", "outcome"],
)

OLLAMA_CIRCUIT_BREAKER_FAILURES_TOTAL = Counter(
    "signaldesk_ollama_circuit_breaker_failures_total",
    "Total Ollama circuit-breaker failures/rejections by model and outcome",
    ["model", "outcome"],
)

OLLAMA_CIRCUIT_BREAKER_STATE = Gauge(
    "signaldesk_ollama_circuit_breaker_state",
    "Current Ollama circuit-breaker state by model (1 = active state)",
    ["model", "state"],
)

PII_GUARDRAIL_EVENTS_TOTAL = Counter(
    "signaldesk_pii_guardrail_events_total",
    "Total PII guardrail detections by surface, entity type, and action",
    ["surface", "entity_type", "action"],
)


def metrics_response() -> Response:
    """Expose Prometheus metrics in text exposition format."""
    return Response(content=generate_latest(), media_type=CONTENT_TYPE_LATEST)
