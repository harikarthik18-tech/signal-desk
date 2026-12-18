"""LLM calls for the pipeline: one budget per run, JSON with one stricter retry.

All calls go through the shared Groq → Ollama helper (open-weight models on
free tiers). Token counts are estimates (characters / 4) and are labelled as
such in the UI.
"""

import asyncio
import json
from dataclasses import dataclass, field
from typing import Any, Dict, Optional

from app.core.config import Settings
from app.core.logging import get_logger

logger = get_logger(__name__)

MAX_CALLS = 12
MAX_SEARCHES = 6
MAX_FETCHES = 12


class CapReached(RuntimeError):
    pass


@dataclass
class Budget:
    """Hard per-run caps. Shared by every stage of one run."""

    calls: int = 0
    searches: int = 0
    fetches: int = 0
    tokens: int = 0
    max_calls: int = MAX_CALLS
    max_searches: int = MAX_SEARCHES
    max_fetches: int = MAX_FETCHES
    notes: list = field(default_factory=list)

    def take(self, kind: str) -> bool:
        used = getattr(self, kind)
        if used >= getattr(self, f"max_{kind}"):
            note = f"{kind} cap reached ({getattr(self, f'max_{kind}')})"
            if note not in self.notes:
                self.notes.append(note)
            return False
        setattr(self, kind, used + 1)
        return True


RATE_LIMIT_WAIT = 8.0
MAX_OUTPUT_TOKENS = 4096


def _model_options(model: str) -> Dict[str, Any]:
    """gpt-oss spends output tokens on hidden reasoning; keep it short so the JSON itself is never cut off."""
    options: Dict[str, Any] = {"max_completion_tokens": MAX_OUTPUT_TOKENS}
    if "gpt-oss" in model:
        options["reasoning_effort"] = "low"
    return options  # seconds to wait once when every model is rate-limited (free tier, per-minute quota)
_BREAKERS: Dict[str, Any] = {}


def _breaker(model: str):
    """Pipeline-only breakers: a burst of 429s in one run must not shut the AI off for the whole app."""
    from app.services.circuit_breaker import CircuitBreaker

    if model not in _BREAKERS:
        _BREAKERS[model] = CircuitBreaker(failure_threshold=25, recovery_timeout_seconds=5.0)
    return _BREAKERS[model]


async def _raw_llm(system_prompt: str, user_prompt: str, settings: Settings, json_mode: bool) -> Optional[str]:
    """The one place that talks to a model (patched in tests).

    Primary → secondary open-weight model (Groq), or Ollama without a Groq key. Provider JSON mode is not
    used: Groq rejects the whole reply (HTTP 400) when gpt-oss emits slightly invalid JSON, while our own
    parser plus one stricter retry recovers it. ``json_mode`` is kept for the call signature.
    """
    from app.services.ai_analyzer import _call_ollama_chat

    if settings.groq_api_key:
        candidates = [
            (settings.groq_base_url, settings.groq_primary_model, settings.groq_api_key),
            (settings.groq_base_url, settings.groq_secondary_model, settings.groq_api_key),
        ]
    else:
        candidates = [
            (settings.ollama_base_url, settings.ollama_primary_model, ""),
            (settings.resolved_ollama_secondary_url(), settings.ollama_secondary_model, ""),
        ]
    for attempt in range(2):
        rate_limited = False
        for base_url, model, api_key in candidates:
            if not model:
                continue
            try:
                return await _call_ollama_chat(
                    base_url=base_url,
                    model=model,
                    system_prompt=system_prompt,
                    user_prompt=user_prompt,
                    timeout_seconds=max(45.0, settings.ollama_timeout_seconds),
                    max_concurrency=settings.ollama_max_concurrency,
                    circuit_breaker=_breaker(model),
                    json_mode=False,
                    breaker_purpose="pipeline",
                    settings=settings,
                    redis_url=settings.resolved_redis_url(),
                    api_key=api_key or None,
                    extra_payload=_model_options(model) if api_key else None,
                )
            except Exception as exc:  # noqa: BLE001 - try the next model
                rate_limited = rate_limited or "429" in str(exc)
                logger.warning("Pipeline LLM call failed", extra={"model": model, "error": str(exc)[:200]})
        if not rate_limited or attempt:
            break
        await asyncio.sleep(RATE_LIMIT_WAIT)
    return None


def _parse(raw: Optional[str]) -> Optional[Dict[str, Any]]:
    if not raw:
        return None
    from app.services.ai_analyzer import _strip_markdown_fences

    text = _strip_markdown_fences(raw)
    try:
        data = json.loads(text)
    except ValueError:
        start, end = text.find("{"), text.rfind("}")
        if start < 0 or end <= start:
            return None
        try:
            data = json.loads(text[start : end + 1])
        except ValueError:
            return None
    return data if isinstance(data, dict) else None


def salvage_findings(raw: Optional[str]) -> Optional[Dict[str, Any]]:
    """A reply cut off mid-way still holds complete findings: keep every finding object that parsed whole."""
    if not raw:
        return None
    start = raw.find('"findings"')
    bracket = raw.find("[", start) if start >= 0 else -1
    if bracket < 0:
        return None
    decoder = json.JSONDecoder()
    pos, items = bracket + 1, []
    while True:
        while pos < len(raw) and raw[pos] in " \r\n\t,":
            pos += 1
        if pos >= len(raw) or raw[pos] != "{":
            break
        try:
            obj, pos = decoder.raw_decode(raw, pos)
        except ValueError:
            break  # the truncated, incomplete finding
        if isinstance(obj, dict):
            items.append(obj)
    if not items:
        return None
    return {"findings": items, "note": "Part of the AI answer was cut off; only complete findings were kept."}


async def complete_json(system_prompt: str, user_prompt: str, settings: Settings, budget: Budget) -> Optional[Dict[str, Any]]:
    """None when the model is unavailable, the output stays invalid, or the call cap is hit."""
    for attempt in range(2):
        if not budget.take("calls"):
            return None
        prompt = user_prompt if attempt == 0 else user_prompt + "\n\nYour previous answer was not valid JSON. Reply with ONE JSON object only, no prose, no code fences."
        raw = await _raw_llm(system_prompt, prompt, settings, True)
        budget.tokens += (len(system_prompt) + len(prompt) + len(raw or "")) // 4
        if raw is None:
            return None  # model unavailable: retrying would only burn the budget
        data = _parse(raw)
        if data is None and '"findings"' in raw:
            data = salvage_findings(raw)
        if data is not None:
            return data
        logger.warning("Pipeline LLM returned invalid JSON", extra={"attempt": attempt + 1})
    return None


async def complete_text(system_prompt: str, user_prompt: str, settings: Settings, budget: Budget) -> Optional[str]:
    if not budget.take("calls"):
        return None
    raw = await _raw_llm(system_prompt, user_prompt, settings, False)
    budget.tokens += (len(system_prompt) + len(user_prompt) + len(raw or "")) // 4
    return raw
