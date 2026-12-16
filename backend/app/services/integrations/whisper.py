"""Groq Whisper speech-to-text (free tier, same GROQ_API_KEY as the chat models)."""

from typing import Optional

import httpx

from app.core.config import Settings, get_settings


class TranscriptionError(RuntimeError):
    pass


def _key(cfg: Settings) -> str:
    return (cfg.groq_whisper_api_key or cfg.groq_api_key or "").strip()


def is_enabled(settings: Optional[Settings] = None) -> bool:
    return bool(_key(settings or get_settings()))


async def transcribe(
    filename: str,
    data: bytes,
    content_type: str = "application/octet-stream",
    *,
    settings: Optional[Settings] = None,
    http_client: Optional[httpx.AsyncClient] = None,
) -> str:
    cfg = settings or get_settings()
    if not is_enabled(cfg):
        raise TranscriptionError("Set GROQ_API_KEY to transcribe recordings.")
    owns = http_client is None
    client = http_client or httpx.AsyncClient(timeout=180.0)
    try:
        resp = await client.post(
            f"{cfg.groq_base_url.rstrip('/')}/audio/transcriptions",
            headers={"Authorization": f"Bearer {_key(cfg)}"},
            data={"model": cfg.groq_whisper_model, "response_format": "json", "temperature": "0"},
            files={"file": (filename or "recording", data, content_type)},
        )
        if resp.status_code >= 400:
            raise TranscriptionError(f"Transcription failed (HTTP {resp.status_code}): {resp.text[:200]}")
        return str(resp.json().get("text") or "").strip()
    finally:
        if owns:
            await client.aclose()
