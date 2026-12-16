from dataclasses import dataclass
import re
from typing import Optional


@dataclass(frozen=True)
class EvidenceCheckResult:
    """Outcome of checking whether an AI quote exists in stored snapshots."""

    is_verified: bool
    matched_source: Optional[str] = None
    normalized_quote: str = ""


def normalize_whitespace(text: str) -> str:
    """Collapse all whitespace runs to single spaces and strip ends."""
    return re.sub(r"\s+", " ", text or "").strip()


def verify_evidence_quote(
    evidence_quote: Optional[str],
    *,
    new_snapshot_text: Optional[str],
    old_snapshot_text: Optional[str] = None,
    has_removed_content: bool = False,
) -> EvidenceCheckResult:
    """Verify `evidence_quote` against the new snapshot (or old snapshot for removed content).

    Whitespace is normalized before substring comparison.
    """
    norm_quote = normalize_whitespace(evidence_quote or "")
    if len(norm_quote) < 3:
        return EvidenceCheckResult(
            is_verified=False,
            matched_source=None,
            normalized_quote=norm_quote,
        )

    norm_new = normalize_whitespace(new_snapshot_text or "")
    if norm_new and norm_quote in norm_new:
        return EvidenceCheckResult(
            is_verified=True,
            matched_source="new_snapshot",
            normalized_quote=norm_quote,
        )

    if has_removed_content and old_snapshot_text:
        norm_old = normalize_whitespace(old_snapshot_text)
        if norm_quote in norm_old:
            return EvidenceCheckResult(
                is_verified=True,
                matched_source="old_snapshot",
                normalized_quote=norm_quote,
            )

    return EvidenceCheckResult(
        is_verified=False,
        matched_source=None,
        normalized_quote=norm_quote,
    )
