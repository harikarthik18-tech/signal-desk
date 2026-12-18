"""Read a public page as plain text.

Order: SSRF guard → robots.txt → Jina Reader (free) → HTTPX + BeautifulSoup.
Redirects are followed one hop at a time and every hop is re-checked by the
URL guard, so a public page cannot bounce us to an internal address.
"""

from dataclasses import dataclass


import httpx

from app.core.config import Settings
from app.core.logging import get_logger
from app.services.collector import FetchError, _fetch_once_safe_redirects
from app.services.extractor import clean_source_text, extract_readable_text
from app.services.integrations import reader
from app.services.robots import RobotsChecker
from app.services.url_guard import UnsafeURLError, validate_public_url

logger = get_logger(__name__)

USER_AGENT = "SignalDeskResearch/1.0 (+https://signaldesk.app)"
MAX_BYTES = 2_000_000
MAX_TEXT = 20_000

_robots = RobotsChecker(ttl_seconds=3600, timeout_seconds=8.0, fail_closed=False)


@dataclass
class Page:
    url: str
    text: str
    method: str  # "jina" | "httpx" | "blocked" | "failed"
    note: str = ""


def _normalise(url: str) -> str:
    clean = (url or "").strip()
    if clean and not clean.lower().startswith(("http://", "https://")):
        clean = "https://" + clean
    return clean


async def fetch_page(url: str, settings: Settings) -> Page:
    clean = _normalise(url)
    try:
        await validate_public_url(clean)
    except (UnsafeURLError, ValueError) as exc:
        return Page(clean, "", "blocked", f"unsafe url: {exc}")
    try:
        decision = await _robots.check(clean, USER_AGENT)
        if not decision.allowed:
            return Page(clean, "", "blocked", "robots.txt disallows")
    except Exception:
        pass  # robots unreachable: treated as allowed (fail-open for missing robots.txt)

    if reader.is_enabled(settings):
        text = await reader.read_url(clean, max_chars=MAX_TEXT, settings=settings)
        if text and len(text) > 200:
            return Page(clean, clean_source_text(text)[:MAX_TEXT], "jina")

    try:
        async with httpx.AsyncClient(timeout=15.0, headers={"User-Agent": USER_AGENT}) as client:
            result = await _fetch_once_safe_redirects(client, clean, max_redirects=3, max_bytes=MAX_BYTES)
        if result.status_code >= 400:
            return Page(clean, "", "failed", f"http {result.status_code}")
        return Page(clean, clean_source_text(extract_readable_text(result.html))[:MAX_TEXT], "httpx")
    except (UnsafeURLError, FetchError) as exc:
        return Page(clean, "", "blocked", str(exc))
    except Exception as exc:
        logger.warning("Page fetch failed", extra={"error": str(exc)})
        return Page(clean, "", "failed", "unreachable")
