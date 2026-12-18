"""Jina Reader: clean, readable text for any public page (handles JS-heavy sites).

Free without a key at a low rate limit; JINA_API_KEY raises it. URLs are
checked with the SSRF guard before being sent anywhere.
"""

from typing import Optional

import httpx

from app.core.config import Settings, get_settings
from app.core.logging import get_logger
from app.services.url_guard import validate_public_url

logger = get_logger(__name__)


def is_enabled(settings: Optional[Settings] = None) -> bool:
    return bool((settings or get_settings()).jina_reader_enabled)


async def read_url(
    url: str,
    *,
    max_chars: int = 8000,
    settings: Optional[Settings] = None,
    http_client: Optional[httpx.AsyncClient] = None,
) -> str:
    cfg = settings or get_settings()
    if not is_enabled(cfg):
        return ""
    clean = url.strip()
    if not clean.lower().startswith(("http://", "https://")):
        clean = "https://" + clean
    try:
        await validate_public_url(clean)
    except Exception:
        return ""
    headers = {"Accept": "text/plain", "X-Return-Format": "text"}
    if cfg.jina_api_key.strip():
        headers["Authorization"] = f"Bearer {cfg.jina_api_key.strip()}"
    owns = http_client is None
    client = http_client or httpx.AsyncClient(timeout=30.0)
    try:
        resp = await client.get(f"https://r.jina.ai/{clean}", headers=headers)
        if resp.status_code >= 400:
            return ""
        return resp.text.strip()[:max_chars]
    except Exception as exc:
        logger.warning("Jina Reader failed", extra={"error": str(exc)})
        return ""
    finally:
        if owns:
            await client.aclose()
