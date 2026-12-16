import re
from typing import List, Optional

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.logging import get_logger
from app.models.price_observation import PriceObservation

logger = get_logger(__name__)

_SYMBOL_CURRENCY = {"$": "USD", "€": "EUR", "£": "GBP"}

_TIER_WORDS = [
    "Free", "Starter", "Basic", "Standard", "Pro", "Professional", "Premium",
    "Business", "Team", "Growth", "Scale", "Enterprise", "Ultimate",
    "Individual", "Company", "Team Plan", "Pro Plan", "Business Plan",
    "Enterprise Plan", "Starter Plan", "Basic Plan", "Premium Plan",
]
# Map lowercase tier -> canonical label
_TIER_MAP = {w.lower(): w for w in _TIER_WORDS}

_PRICE_RE = re.compile(
    r"(?P<code_pre>USD|EUR|GBP)\s*(?P<amt1>\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)"
    r"|(?P<sym>[$€£])\s*(?P<amt2>\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)"
    r"|(?P<amt3>\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(?P<code_post>USD|EUR|GBP)",
    re.IGNORECASE,
)


def _find_tier(text: str) -> Optional[str]:
    lower = text.lower()
    best: Optional[str] = None
    best_pos = -1
    for tier_lower, canonical in _TIER_MAP.items():
        # word-boundary search for each occurrence; keep nearest (largest pos)
        for m in re.finditer(r"\b" + re.escape(tier_lower) + r"\b", lower):
            if m.start() > best_pos:
                best_pos = m.start()
                best = canonical
                # Prefer longer multiword matches at same position
            elif m.start() == best_pos and best is not None and len(canonical) > len(best):
                best = canonical
    return best


def _label_for(lines: List[str], line_idx: int, match_start: int, match_end: int) -> str:
    line = lines[line_idx]
    preceding = line[:match_start]
    tier = _find_tier(preceding)
    if tier:
        # Normalise "Pro Plan" -> "Pro" etc? Keep tier word; strip trailing Plan for brevity
        # Keep as found but without redundant " Plan" suffix handling is not expected;
        # tests expect e.g. "Pro". Map multiword to first word.
        return tier.split()[0] if " " in tier else tier
    following = line[match_end:]
    tier_after = _find_tier(following[:60])
    if tier_after:
        return tier_after.split()[0] if " " in tier_after else tier_after
    # Nearest non-empty line above within 2 lines
    for back in range(1, 3):
        idx = line_idx - back
        if idx < 0:
            break
        above = lines[idx].strip()
        if above:
            # If above line itself contains a price, still use trimmed line as label context
            label = above.strip()
            # Avoid excessively long labels
            if len(label) > 60:
                label = label[:60].strip()
            return label
    return "General"


def extract_prices(text: str) -> List[dict]:
    """Extract monetary amounts from text. Pure function."""
    if not text:
        return []
    lines = text.splitlines()
    results: List[dict] = []
    seen = set()
    for idx, line in enumerate(lines):
        for m in _PRICE_RE.finditer(line):
            if m.group("sym"):
                currency = _SYMBOL_CURRENCY[m.group("sym")]
                amount_str = m.group("amt2")
            elif m.group("code_pre"):
                currency = m.group("code_pre").upper()
                amount_str = m.group("amt1")
            else:
                currency = m.group("code_post").upper()
                amount_str = m.group("amt3")
            try:
                amount = float(amount_str.replace(",", ""))
            except (ValueError, TypeError):
                continue
            label = _label_for(lines, idx, m.start(), m.end())
            key = (label, currency, amount)
            if key in seen:
                continue
            seen.add(key)
            context = line.strip()[:200]
            results.append(
                {"label": label, "currency": currency, "amount": amount, "context": context}
            )
    return results


def store_prices(db: Session, snapshot, user_id: int, competitor_id: int) -> int:
    """Store extracted prices for a snapshot. Idempotent per snapshot."""
    snapshot_id = getattr(snapshot, "id", None)
    if snapshot_id is None:
        return 0
    existing = db.scalar(
        select(PriceObservation).where(PriceObservation.snapshot_id == snapshot_id)
    )
    if existing is not None:
        return 0
    prices = extract_prices(getattr(snapshot, "content_text", "") or "")
    if not prices:
        return 0
    captured_at = getattr(snapshot, "fetched_at", None)
    tracked_page_id = getattr(snapshot, "tracked_page_id", None)
    for p in prices:
        obs = PriceObservation(
            user_id=user_id,
            competitor_id=competitor_id,
            tracked_page_id=tracked_page_id,
            snapshot_id=snapshot_id,
            label=p["label"],
            currency=p["currency"],
            amount=p["amount"],
            context=p["context"],
            captured_at=captured_at,
        )
        db.add(obs)
    db.commit()
    logger.info(
        "Stored price observations",
        extra={"snapshot_id": snapshot_id, "count": len(prices)},
    )
    return len(prices)
