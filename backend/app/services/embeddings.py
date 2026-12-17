"""Text embeddings for Knowledge Hub retrieval (free providers only).

- gemini: Google Gemini API free tier (key from https://aistudio.google.com/apikey)
- ollama: a local embedding model such as nomic-embed-text
- none:   no vectors; retrieval falls back to keyword scoring

Vectors are truncated to ``embedding_dimensions`` and L2-normalised, so a
dot product is the cosine similarity. Any failure returns ``None`` and the
caller falls back to keyword matching; embeddings never block a reply.
"""

import math
from typing import List, Optional

import httpx

from app.core.config import Settings, get_settings
from app.core.logging import get_logger
from app.services.pii_guard import guard_text

logger = get_logger(__name__)

_GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:embedContent"


def resolve_provider(settings: Optional[Settings] = None) -> str:
    cfg = settings or get_settings()
    provider = (cfg.embedding_provider or "auto").strip().lower()
    if provider == "auto":
        return "gemini" if (cfg.gemini_api_key or "").strip() else "none"
    if provider == "gemini" and not (cfg.gemini_api_key or "").strip():
        return "none"
    return provider if provider in {"gemini", "ollama"} else "none"


def _normalise(values: List[float], dims: int) -> Optional[List[float]]:
    vec = [float(v) for v in values[: max(8, dims)]]
    norm = math.sqrt(sum(v * v for v in vec))
    if not vec or norm == 0:
        return None
    return [round(v / norm, 6) for v in vec]


async def embed_text(
    text: str,
    *,
    settings: Optional[Settings] = None,
    http_client: Optional[httpx.AsyncClient] = None,
) -> Optional[List[float]]:
    cfg = settings or get_settings()
    provider = resolve_provider(cfg)
    clean = guard_text(
        (text or "").strip()[:4000],
        surface=f"embeddings:{provider}",
        settings=cfg,
        allow_block=False,
    ).sanitized_text
    if provider == "none" or not clean:
        return None

    owns = http_client is None
    client = http_client or httpx.AsyncClient(timeout=15.0)
    try:
        if provider == "gemini":
            resp = await client.post(
                _GEMINI_URL.format(model=cfg.gemini_embedding_model),
                headers={"x-goog-api-key": cfg.gemini_api_key.strip()},
                json={
                    "model": f"models/{cfg.gemini_embedding_model}",
                    "content": {"parts": [{"text": clean}]},
                },
            )
            resp.raise_for_status()
            values = (resp.json().get("embedding") or {}).get("values") or []
        else:  # ollama
            resp = await client.post(
                f"{cfg.ollama_base_url.rstrip('/')}/api/embed",
                json={"model": cfg.ollama_embedding_model, "input": clean},
            )
            resp.raise_for_status()
            rows = resp.json().get("embeddings") or []
            values = rows[0] if rows else []
        return _normalise(values, cfg.embedding_dimensions)
    except Exception as exc:
        logger.warning("Embedding failed", extra={"provider": provider, "error": str(exc)})
        return None
    finally:
        if owns:
            await client.aclose()


def cosine(a: Optional[List[float]], b: Optional[List[float]]) -> Optional[float]:
    if not a or not b:
        return None
    n = min(len(a), len(b))
    return sum(a[i] * b[i] for i in range(n))
