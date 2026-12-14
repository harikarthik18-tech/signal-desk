from fastapi import Response
from prometheus_client import CONTENT_TYPE_LATEST, Counter, Histogram, generate_latest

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


def metrics_response() -> Response:
    """Expose Prometheus metrics in text exposition format."""
    return Response(content=generate_latest(), media_type=CONTENT_TYPE_LATEST)
