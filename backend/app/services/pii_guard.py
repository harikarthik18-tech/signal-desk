"""Built-in PII and secret detection guardrails for AI inputs, outputs, and ingestion.

Pure-Python implementation combining pattern matching with checksum validation
(Luhn for payment cards, ISO 13616 MOD-97 for IBANs, Verhoeff for Aadhaar) and
strict context rules so normal business text, dates, URLs, and pricing do not
false-positive.
"""

from __future__ import annotations

import ipaddress
import re
from dataclasses import dataclass, field
from typing import Any, Dict, Iterable, List, Optional, Sequence, Tuple

from app.core.config import Settings, get_settings
from app.core.logging import get_logger
from app.core.metrics import PII_GUARDRAIL_EVENTS_TOTAL

logger = get_logger(__name__)

VALID_GUARDRAIL_MODES = frozenset({"redact", "block", "warn"})

ENTITY_LABELS: Dict[str, str] = {
    "email": "Email address",
    "phone": "Phone number",
    "credit_card": "Payment card",
    "ssn": "SSN",
    "iban": "IBAN",
    "pan": "PAN ID",
    "aadhaar": "Aadhaar ID",
    "passport": "Passport number",
    "bank_account": "Bank/account number",
    "ip_address": "IP address",
    "api_key": "API key / secret",
    "street_address": "Street address",
}

ALL_ENTITY_TYPES: Tuple[str, ...] = tuple(ENTITY_LABELS.keys())

_PLACEHOLDER_PREFIX = "[REDACTED_"

# Higher priority wins when two spans overlap.
_ENTITY_PRIORITY: Dict[str, int] = {
    "api_key": 100,
    "credit_card": 95,
    "iban": 90,
    "ssn": 85,
    "aadhaar": 80,
    "pan": 78,
    "passport": 75,
    "bank_account": 72,
    "email": 70,
    "phone": 60,
    "ip_address": 55,
    "street_address": 50,
}

# -------------------------------------------------------------------- checksums
_VERHOEFF_D = (
    (0, 1, 2, 3, 4, 5, 6, 7, 8, 9),
    (1, 2, 3, 4, 0, 6, 7, 8, 9, 5),
    (2, 3, 4, 0, 1, 7, 8, 9, 5, 6),
    (3, 4, 0, 1, 2, 8, 9, 5, 6, 7),
    (4, 0, 1, 2, 3, 9, 5, 6, 7, 8),
    (5, 9, 8, 7, 6, 0, 4, 3, 2, 1),
    (6, 5, 9, 8, 7, 1, 0, 4, 3, 2),
    (7, 6, 5, 9, 8, 2, 1, 0, 4, 3),
    (8, 7, 6, 5, 9, 3, 2, 1, 0, 4),
    (9, 8, 7, 6, 5, 4, 3, 2, 1, 0),
)
_VERHOEFF_P = (
    (0, 1, 2, 3, 4, 5, 6, 7, 8, 9),
    (1, 5, 7, 6, 2, 8, 3, 0, 9, 4),
    (5, 8, 0, 3, 7, 9, 6, 1, 4, 2),
    (8, 9, 1, 6, 0, 4, 3, 5, 2, 7),
    (9, 4, 5, 3, 1, 2, 6, 8, 7, 0),
    (4, 2, 8, 6, 5, 7, 3, 9, 0, 1),
    (2, 7, 9, 3, 8, 0, 6, 4, 1, 5),
    (7, 0, 4, 6, 9, 1, 3, 2, 5, 8),
)


def _passes_luhn(digits: str) -> bool:
    if not digits.isdigit() or len(digits) < 13 or len(digits) > 19:
        return False
    if len(set(digits)) == 1:
        return False
    total = 0
    for idx, ch in enumerate(reversed(digits)):
        n = ord(ch) - 48
        if idx % 2 == 1:
            n *= 2
            if n > 9:
                n -= 9
        total += n
    return total % 10 == 0


def _passes_iban_checksum(raw: str) -> bool:
    cleaned = re.sub(r"\s+", "", raw).upper()
    if len(cleaned) < 15 or len(cleaned) > 34 or not cleaned[:2].isalpha() or not cleaned[2:4].isdigit():
        return False
    rearranged = cleaned[4:] + cleaned[:4]
    expanded = "".join(str(ord(ch) - 55) if ch.isalpha() else ch for ch in rearranged)
    remainder = 0
    for ch in expanded:
        remainder = (remainder * 10 + (ord(ch) - 48)) % 97
    return remainder == 1


def _passes_verhoeff(digits: str) -> bool:
    if not digits.isdigit() or len(digits) != 12 or digits[0] in {"0", "1"}:
        return False
    if len(set(digits)) == 1:
        return False
    c = 0
    for i, ch in enumerate(reversed(digits)):
        c = _VERHOEFF_D[c][_VERHOEFF_P[i % 8][ord(ch) - 48]]
    return c == 0


# --------------------------------------------------------------------- patterns
_PEM_KEY_RE = re.compile(
    r"-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----"
)
_KNOWN_SECRET_RE = re.compile(
    r"\b(?:"
    r"sk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{16,}"
    r"|gsk_[A-Za-z0-9]{16,}"
    r"|tvly-[A-Za-z0-9_-]{12,}"
    r"|gh[pousr]_[A-Za-z0-9]{20,}"
    r"|github_pat_[A-Za-z0-9_]{20,}"
    r"|xox[baprs]-[A-Za-z0-9-]{10,}"
    r"|AKIA[0-9A-Z]{16}"
    r"|AIza[0-9A-Za-z_-]{30,}"
    r"|jina_[A-Za-z0-9_-]{16,}"
    r"|ntn_[A-Za-z0-9_-]{16,}"
    r"|sk-lf-[A-Za-z0-9-]{16,}"
    r"|pk-lf-[A-Za-z0-9-]{16,}"
    r")\b"
)
_JWT_RE = re.compile(r"\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b")
_BEARER_RE = re.compile(r"\bBearer\s+[A-Za-z0-9._-]{20,}\b")

_EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")

_CARD_RE = re.compile(
    r"(?<![A-Za-z0-9])(?:"
    r"\d{4}(?:[ -]\d{4}){2,3}(?:[ -]\d{1,4})?"
    r"|\d{4}[ -]\d{6}[ -]\d{5}"
    r"|\d{13,19}"
    r")(?![A-Za-z0-9])"
)

_SSN_DASHED_RE = re.compile(r"\b(?!000|666|9\d\d)\d{3}-(?!00)\d{2}-(?!0000)\d{4}\b")
_SSN_CONTEXT_RE = re.compile(
    r"(?i)\b(?:ssn|social\s*security(?:\s*(?:no|number|#))?)\s*[:#-]?\s*((?!000|666|9\d\d)\d{3}[-\s]?(?!00)\d{2}[-\s]?(?!0000)\d{4})\b"
)

_IBAN_RE = re.compile(r"\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]){11,30}\b")
_PAN_RE = re.compile(r"\b[A-Z]{3}[ABCFGHLJPTF][A-Z]\d{4}[A-Z]\b")
_AADHAAR_GROUPED_RE = re.compile(r"\b[2-9]\d{3}[\s-]\d{4}[\s-]\d{4}\b")
_AADHAAR_CONTEXT_RE = re.compile(
    r"(?i)\b(?:aadhaar|aadhar|uidai)\s*(?:no|number|#|:)?\s*[:#-]?\s*([2-9]\d{3}[\s-]?\d{4}[\s-]?\d{4})\b"
)

_PASSPORT_RE = re.compile(
    r"(?i)\bpassport\s*(?:no|number|num|#|:)?\s*[:#-]?\s*([A-Z0-9]{6,10})\b"
)
_BANK_ACCOUNT_RE = re.compile(
    r"(?i)\b(?:bank\s*account|acct|account\s*(?:no|number|#)|routing\s*(?:no|number|#))\s*[:#-]?\s*(\d{6,17})\b"
)

_PHONE_FORMATTED_RE = re.compile(
    r"(?<![A-Za-z0-9.])(?:"
    r"\+\d{1,3}[\s.-]?\(?\d{2,4}\)?[\s.-]?\d{3,5}[\s.-]?\d{3,5}"
    r"|\+\d{10,15}"
    r"|\(\d{3}\)[\s.-]?\d{3}[\s.-]?\d{4}"
    r"|\d{3}[\s.-]\d{3}[\s.-]\d{4}"
    r")(?![A-Za-z0-9.])"
)
_PHONE_CONTEXT_RE = re.compile(
    r"(?i)\b(?:phone|tel|telephone|mobile|cell|whatsapp|call|contact)\s*(?:no|number|#|:)?\s*[:#-]?\s*(\+?\d[\d\s().-]{8,16}\d)\b"
)

_IPV4_RE = re.compile(
    r"(?<![A-Za-z0-9.])(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?![A-Za-z0-9.])"
)

_STREET_ADDRESS_RE = re.compile(
    r"\b\d{1,5}\s+(?:[A-Z][a-zA-Z0-9'.-]+\s+){1,4}"
    r"(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Lane|Ln|Drive|Dr|Court|Ct|Way|Parkway|Pkwy)\b\.?"
    r"(?:\s*,?\s*(?:Apt|Suite|Ste|Unit|#)\s*[A-Za-z0-9-]+)?"
)


# -------------------------------------------------------------------- masking
def _mask_preview(entity_type: str, raw: str) -> str:
    if entity_type == "email" and "@" in raw:
        local, domain = raw.split("@", 1)
        prefix = local[0] if len(local) > 1 else ""
        return f"{prefix}***@{domain}"
    if entity_type == "credit_card":
        digits = re.sub(r"\D", "", raw)
        return f"****-****-****-{digits[-4:]}"
    if entity_type in {"phone", "ssn", "aadhaar", "bank_account"}:
        digits = re.sub(r"\D", "", raw)
        tail = digits[-4:] if len(digits) >= 4 else "****"
        return f"***-{tail}"
    if entity_type == "ip_address":
        parts = raw.split(".")
        if len(parts) == 4:
            return f"{parts[0]}.***.***.{parts[3]}"
        return "***.***"
    if entity_type == "api_key":
        clean = raw.strip()
        if clean.startswith("-----BEGIN"):
            return "-----BEGIN PRIVATE KEY-----***"
        if len(clean) >= 8:
            return f"{clean[:4]}****{clean[-2:]}"
        return "****"
    if entity_type in {"iban", "pan", "passport"}:
        clean = re.sub(r"\s+", "", raw)
        if len(clean) >= 6:
            return f"{clean[:2]}****{clean[-2:]}"
        return "****"
    return "***"


def _placeholder(entity_type: str) -> str:
    return f"{_PLACEHOLDER_PREFIX}{entity_type.upper()}]"


# ------------------------------------------------------------------ dataclasses
@dataclass(frozen=True)
class PIIMatch:
    entity_type: str
    start: int
    end: int
    masked_preview: str


@dataclass
class PIIGuardResult:
    original_text: str
    sanitized_text: str
    has_pii: bool
    action: str  # "none" | "warned" | "redacted" | "blocked"
    mode: str
    matches: List[PIIMatch] = field(default_factory=list)
    entity_counts: Dict[str, int] = field(default_factory=dict)

    def to_summary(self) -> Optional[Dict[str, Any]]:
        if not self.has_pii:
            return None
        return {
            "detected": True,
            "action": self.action,
            "mode": self.mode,
            "total": sum(self.entity_counts.values()),
            "entities": list(self.entity_counts.keys()),
            "entity_counts": dict(self.entity_counts),
            "previews": [
                {"entity_type": m.entity_type, "preview": m.masked_preview}
                for m in self.matches[:12]
            ],
        }


class PIIDetectedError(ValueError):
    """Raised in block mode when PII is detected in a user-submitted payload."""

    def __init__(self, result: PIIGuardResult, surface: str = "input") -> None:
        self.result = result
        self.surface = surface
        labels = ", ".join(
            f"{ENTITY_LABELS.get(k, k)} ({v})" for k, v in result.entity_counts.items()
        )
        super().__init__(
            f"Sensitive personal data detected ({labels}). "
            "Please remove it before submitting, or switch PII guardrails to redact mode."
        )


def _enabled_entities(settings: Settings) -> Optional[frozenset[str]]:
    raw = (getattr(settings, "pii_guardrails_entities", "") or "").strip()
    if not raw:
        return None
    picked = {item.strip().lower() for item in raw.split(",") if item.strip()}
    valid = frozenset(e for e in picked if e in ENTITY_LABELS)
    return valid or None


def resolve_mode(settings: Optional[Settings] = None) -> str:
    cfg = settings or get_settings()
    mode = (getattr(cfg, "pii_guardrails_mode", "redact") or "redact").strip().lower()
    return mode if mode in VALID_GUARDRAIL_MODES else "redact"


def _inside_redacted_placeholder(text: str, start: int, end: int) -> bool:
    window_start = max(0, start - 20)
    snippet = text[window_start : min(len(text), end + 2)]
    return _PLACEHOLDER_PREFIX in snippet and "]" in snippet


def _collect_matches(
    text: str,
    *,
    allowed_entities: Optional[frozenset[str]] = None,
) -> List[PIIMatch]:
    if not text:
        return []

    def enabled(entity_type: str) -> bool:
        return allowed_entities is None or entity_type in allowed_entities

    raw_matches: List[PIIMatch] = []

    if enabled("api_key"):
        for pattern in (_PEM_KEY_RE, _KNOWN_SECRET_RE, _JWT_RE, _BEARER_RE):
            for m in pattern.finditer(text):
                raw_matches.append(
                    PIIMatch("api_key", m.start(), m.end(), _mask_preview("api_key", m.group(0)))
                )

    if enabled("email"):
        for m in _EMAIL_RE.finditer(text):
            raw_matches.append(
                PIIMatch("email", m.start(), m.end(), _mask_preview("email", m.group(0)))
            )

    if enabled("credit_card"):
        for m in _CARD_RE.finditer(text):
            digits = re.sub(r"\D", "", m.group(0))
            if _passes_luhn(digits):
                raw_matches.append(
                    PIIMatch("credit_card", m.start(), m.end(), _mask_preview("credit_card", m.group(0)))
                )

    if enabled("iban"):
        for m in _IBAN_RE.finditer(text):
            if _passes_iban_checksum(m.group(0)):
                raw_matches.append(
                    PIIMatch("iban", m.start(), m.end(), _mask_preview("iban", m.group(0)))
                )

    if enabled("ssn"):
        for m in _SSN_DASHED_RE.finditer(text):
            raw_matches.append(
                PIIMatch("ssn", m.start(), m.end(), _mask_preview("ssn", m.group(0)))
            )
        for m in _SSN_CONTEXT_RE.finditer(text):
            val = m.group(1)
            raw_matches.append(
                PIIMatch("ssn", m.start(1), m.end(1), _mask_preview("ssn", val))
            )

    if enabled("aadhaar"):
        for m in _AADHAAR_GROUPED_RE.finditer(text):
            digits = re.sub(r"\D", "", m.group(0))
            if _passes_verhoeff(digits):
                raw_matches.append(
                    PIIMatch("aadhaar", m.start(), m.end(), _mask_preview("aadhaar", m.group(0)))
                )
        for m in _AADHAAR_CONTEXT_RE.finditer(text):
            digits = re.sub(r"\D", "", m.group(1))
            if _passes_verhoeff(digits):
                raw_matches.append(
                    PIIMatch("aadhaar", m.start(1), m.end(1), _mask_preview("aadhaar", m.group(1)))
                )

    if enabled("pan"):
        for m in _PAN_RE.finditer(text):
            raw_matches.append(
                PIIMatch("pan", m.start(), m.end(), _mask_preview("pan", m.group(0)))
            )

    if enabled("passport"):
        for m in _PASSPORT_RE.finditer(text):
            val = m.group(1)
            if any(ch.isdigit() for ch in val):
                raw_matches.append(
                    PIIMatch("passport", m.start(1), m.end(1), _mask_preview("passport", val))
                )

    if enabled("bank_account"):
        for m in _BANK_ACCOUNT_RE.finditer(text):
            val = m.group(1)
            raw_matches.append(
                PIIMatch("bank_account", m.start(1), m.end(1), _mask_preview("bank_account", val))
            )

    if enabled("phone"):
        for m in _PHONE_FORMATTED_RE.finditer(text):
            raw = m.group(0)
            digits = re.sub(r"\D", "", raw)
            if not (10 <= len(digits) <= 15) or len(set(digits)) == 1:
                continue
            # Avoid matching YYYY-MM-DD style dates or IPv4-like dotted sequences.
            if re.fullmatch(r"\d{4}-\d{2}-\d{2}", raw) or raw.count(".") == 3:
                continue
            raw_matches.append(
                PIIMatch("phone", m.start(), m.end(), _mask_preview("phone", raw))
            )
        for m in _PHONE_CONTEXT_RE.finditer(text):
            val = m.group(1)
            digits = re.sub(r"\D", "", val)
            if 10 <= len(digits) <= 15 and len(set(digits)) > 1:
                raw_matches.append(
                    PIIMatch("phone", m.start(1), m.end(1), _mask_preview("phone", val))
                )

    if enabled("ip_address"):
        for m in _IPV4_RE.finditer(text):
            raw = m.group(0)
            if m.start() > 0 and text[m.start() - 1] in {"v", "V"}:
                continue
            try:
                ip_obj = ipaddress.ip_address(raw)
            except ValueError:
                continue
            if ip_obj.is_loopback or ip_obj.is_unspecified or raw == "255.255.255.255":
                continue
            raw_matches.append(
                PIIMatch("ip_address", m.start(), m.end(), _mask_preview("ip_address", raw))
            )

    if enabled("street_address"):
        for m in _STREET_ADDRESS_RE.finditer(text):
            raw_matches.append(
                PIIMatch("street_address", m.start(), m.end(), _mask_preview("street_address", m.group(0)))
            )

    # Filter out spans inside already-redacted placeholders and resolve overlaps.
    filtered = [m for m in raw_matches if not _inside_redacted_placeholder(text, m.start, m.end)]
    filtered.sort(
        key=lambda m: (
            -_ENTITY_PRIORITY.get(m.entity_type, 0),
            -(m.end - m.start),
            m.start,
        )
    )

    accepted: List[PIIMatch] = []
    for cand in filtered:
        if any(not (cand.end <= ex.start or cand.start >= ex.end) for ex in accepted):
            continue
        accepted.append(cand)

    accepted.sort(key=lambda m: m.start)
    return accepted


def _apply_redactions(text: str, matches: Sequence[PIIMatch]) -> str:
    if not matches:
        return text
    chunks: List[str] = []
    cursor = 0
    for match in matches:
        chunks.append(text[cursor : match.start])
        chunks.append(_placeholder(match.entity_type))
        cursor = match.end
    chunks.append(text[cursor:])
    return "".join(chunks)


def scan_pii(
    text: str,
    *,
    settings: Optional[Settings] = None,
) -> PIIGuardResult:
    """Scan text for PII and compute a redacted version without applying policy enforcement."""
    cfg = settings or get_settings()
    raw = text or ""
    allowed = _enabled_entities(cfg)
    matches = _collect_matches(raw, allowed_entities=allowed)
    counts: Dict[str, int] = {}
    for m in matches:
        counts[m.entity_type] = counts.get(m.entity_type, 0) + 1
    sanitized = _apply_redactions(raw, matches) if matches else raw
    mode = resolve_mode(cfg)
    action = "none" if not matches else ("redacted" if mode == "redact" else "warned" if mode == "warn" else "blocked")
    return PIIGuardResult(
        original_text=raw,
        sanitized_text=sanitized,
        has_pii=bool(matches),
        action=action,
        mode=mode,
        matches=matches,
        entity_counts=counts,
    )


def guard_text(
    text: str,
    *,
    surface: str = "input",
    settings: Optional[Settings] = None,
    allow_block: bool = True,
) -> PIIGuardResult:
    """Apply configured PII guardrail policy to `text`.

    - Disabled: returns original text unchanged (`action="none"`).
    - `redact`: masks detected PII and records metrics/logs.
    - `warn`: preserves original text and records metrics/logs.
    - `block`: raises `PIIDetectedError` when `allow_block=True`; otherwise falls
      back to redaction so background pipelines never leak PII.
    """
    cfg = settings or get_settings()
    raw = text or ""
    if not getattr(cfg, "pii_guardrails_enabled", True) or not raw:
        return PIIGuardResult(
            original_text=raw,
            sanitized_text=raw,
            has_pii=False,
            action="none",
            mode=resolve_mode(cfg),
        )

    result = scan_pii(raw, settings=cfg)
    if not result.has_pii:
        return result

    mode = result.mode
    if mode == "block" and allow_block:
        action = "blocked"
        _record_guard_event(surface, result.entity_counts, action)
        raise PIIDetectedError(
            PIIGuardResult(
                original_text=raw,
                sanitized_text=result.sanitized_text,
                has_pii=True,
                action=action,
                mode=mode,
                matches=result.matches,
                entity_counts=result.entity_counts,
            ),
            surface=surface,
        )

    if mode == "warn":
        final_text = raw
        action = "warned"
    else:
        final_text = result.sanitized_text
        action = "redacted"

    _record_guard_event(surface, result.entity_counts, action)
    return PIIGuardResult(
        original_text=raw,
        sanitized_text=final_text,
        has_pii=True,
        action=action,
        mode=mode,
        matches=result.matches,
        entity_counts=result.entity_counts,
    )


def _record_guard_event(surface: str, entity_counts: Dict[str, int], action: str) -> None:
    for entity_type, count in entity_counts.items():
        try:
            PII_GUARDRAIL_EVENTS_TOTAL.labels(
                surface=surface,
                entity_type=entity_type,
                action=action,
            ).inc(count)
        except Exception:
            pass
    logger.warning(
        "PII guardrail triggered",
        extra={
            "surface": surface,
            "action": action,
            "entity_counts": entity_counts,
        },
    )


def sanitize_value(
    value: Any,
    *,
    surface: str = "input",
    settings: Optional[Settings] = None,
    allow_block: bool = True,
) -> Tuple[Any, Optional[Dict[str, Any]]]:
    """Recursively guard strings inside nested dicts/lists (e.g., AI Studio inputs)."""
    summaries: List[Optional[Dict[str, Any]]] = []

    def _walk(node: Any) -> Any:
        if isinstance(node, str):
            res = guard_text(node, surface=surface, settings=settings, allow_block=allow_block)
            if res.has_pii:
                summaries.append(res.to_summary())
            return res.sanitized_text
        if isinstance(node, list):
            return [_walk(item) for item in node]
        if isinstance(node, dict):
            return {k: _walk(v) for k, v in node.items()}
        return node

    sanitized = _walk(value)
    return sanitized, merge_guard_summaries(*summaries)


def merge_guard_summaries(*summaries: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """Combine multiple PII guardrail summary dicts into one concise summary."""
    merged_counts: Dict[str, int] = {}
    previews: List[Dict[str, str]] = []
    seen_previews: set[tuple[str, str]] = set()
    actions: List[str] = []
    mode = "redact"

    for summary in summaries:
        if not isinstance(summary, dict) or not summary.get("detected"):
            continue
        mode = str(summary.get("mode") or mode)
        if summary.get("action"):
            actions.append(str(summary["action"]))
        for entity, count in (summary.get("entity_counts") or {}).items():
            merged_counts[entity] = merged_counts.get(entity, 0) + int(count or 0)
        for item in summary.get("previews") or []:
            if not isinstance(item, dict):
                continue
            key = (str(item.get("entity_type") or ""), str(item.get("preview") or ""))
            if key not in seen_previews and len(previews) < 12:
                seen_previews.add(key)
                previews.append({"entity_type": key[0], "preview": key[1]})

    if not merged_counts:
        return None

    if "blocked" in actions:
        action = "blocked"
    elif "redacted" in actions:
        action = "redacted"
    else:
        action = "warned"

    return {
        "detected": True,
        "action": action,
        "mode": mode,
        "total": sum(merged_counts.values()),
        "entities": list(merged_counts.keys()),
        "entity_counts": merged_counts,
        "previews": previews,
    }
