from dataclasses import dataclass
import difflib
import re
from typing import List, Optional, Tuple

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.logging import get_logger
from app.models.change import Change
from app.models.snapshot import Snapshot

logger = get_logger(__name__)

_MONTH_NAMES = (
    r"(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|"
    r"Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)"
)

_NOISE_PATTERNS: Tuple[Tuple[re.Pattern[str], str], ...] = (
    # ISO 8601 dates & timestamps
    (
        re.compile(
            r"\b\d{4}[-/]\d{1,2}[-/]\d{1,2}"
            r"(?:[T ]\d{1,2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?\b",
            re.IGNORECASE,
        ),
        "<DATE>",
    ),
    # Written dates: Dec 14, 2026 / December 14th 2026 / 14 Dec 2026
    (
        re.compile(rf"\b{_MONTH_NAMES}\s+\d{{1,2}}(?:st|nd|rd|th)?,?\s+\d{{4}}\b", re.IGNORECASE),
        "<DATE>",
    ),
    (
        re.compile(rf"\b\d{{1,2}}(?:st|nd|rd|th)?\s+{_MONTH_NAMES},?\s+\d{{4}}\b", re.IGNORECASE),
        "<DATE>",
    ),
    # Numeric dates: 12/14/2026 or 14-12-2026
    (re.compile(r"\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b"), "<DATE>"),
    # Time of day: 10:30 AM UTC / 14:22:05
    (
        re.compile(
            r"\b\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:AM|PM|UTC|GMT|EST|EDT|PST|PDT|IST))*\b",
            re.IGNORECASE,
        ),
        "<TIME>",
    ),
    # Relative timestamps: "updated 5 minutes ago", "3 days ago"
    (
        re.compile(
            r"\b(?:(?:last\s+)?(?:updated|refreshed|posted|modified)\s+)?"
            r"\d+\s+(?:second|minute|hour|day|week|month|year)s?\s+ago\b",
            re.IGNORECASE,
        ),
        "<RELATIVE_TIME>",
    ),
    # Copyright year ranges
    (
        re.compile(r"(?:©|\bcopyright\b)\s*\d{4}(?:\s*[-–]\s*\d{4})?", re.IGNORECASE),
        "© <YEAR>",
    ),
)


@dataclass(frozen=True)
class DiffResult:
    """Meaningful diff extracted between two snapshots."""

    diff_text: str
    added_text: str
    removed_text: str


def _clean_whitespace_lines(text: str) -> List[str]:
    lines: List[str] = []
    for raw_line in (text or "").splitlines():
        normalized = re.sub(r"[ \t\r\f\v]+", " ", raw_line).strip()
        if normalized:
            lines.append(normalized)
    return lines


def normalize_noise_line(line: str) -> str:
    """Normalize whitespace and transient date/time noise in a single line."""
    normalized = re.sub(r"[ \t\r\f\v]+", " ", line).strip()
    for pattern, token in _NOISE_PATTERNS:
        normalized = pattern.sub(token, normalized)
    return re.sub(r"\s+", " ", normalized).strip()


def compute_meaningful_diff(previous_text: str, current_text: str) -> Optional[DiffResult]:
    """Compare two extracted texts, ignoring whitespace and date/timestamp noise.

    Returns None when there are no meaningful changes.
    """
    prev_raw = _clean_whitespace_lines(previous_text)
    curr_raw = _clean_whitespace_lines(current_text)

    prev_norm = [normalize_noise_line(line) for line in prev_raw]
    curr_norm = [normalize_noise_line(line) for line in curr_raw]

    if prev_norm == curr_norm:
        return None

    matcher = difflib.SequenceMatcher(None, prev_norm, curr_norm)
    added_lines: List[str] = []
    removed_lines: List[str] = []
    diff_chunks: List[str] = []

    for tag, i1, i2, j1, j2 in matcher.get_opcodes():
        if tag == "equal":
            continue
        old_block = prev_raw[i1:i2]
        new_block = curr_raw[j1:j2]
        if old_block:
            removed_lines.extend(old_block)
            diff_chunks.extend(f"- {line}" for line in old_block)
        if new_block:
            added_lines.extend(new_block)
            diff_chunks.extend(f"+ {line}" for line in new_block)

    if not added_lines and not removed_lines:
        return None

    return DiffResult(
        diff_text="\n".join(diff_chunks),
        added_text="\n".join(added_lines),
        removed_text="\n".join(removed_lines),
    )


def _maybe_create_visual_change(db, previous_snapshot, current_snapshot):
    from app.models.insight import Insight
    from app.models.review import Review
    from app.services.screenshot import hamming_distance

    prev_hash = getattr(previous_snapshot, "screenshot_hash", None)
    curr_hash = getattr(current_snapshot, "screenshot_hash", None)
    if not prev_hash or not curr_hash:
        return None
    distance = hamming_distance(prev_hash, curr_hash)
    if distance is None or distance <= 10:
        return None
    diff_text = (
        f"Visual layout changed (screenshot difference detected): "
        f"average-hash Hamming distance {distance}/64 "
        f"(previous {prev_hash}, current {curr_hash})"
    )
    change = Change(
        user_id=current_snapshot.user_id,
        tracked_page_id=current_snapshot.tracked_page_id,
        previous_snapshot_id=previous_snapshot.id,
        current_snapshot_id=current_snapshot.id,
        diff_text=diff_text,
        added_text=diff_text,
        removed_text=None,
        status="pending",
    )
    db.add(change)
    db.flush()
    insight = Insight(
        user_id=current_snapshot.user_id,
        change_id=change.id,
        summary="Visual layout changed (screenshot difference detected)",
        category="visual",
        importance="medium",
        evidence_quote=diff_text,
        is_verified=False,
        analysis_status="no_ai",
        model_used=None,
        original_ai_payload={"reason": "visual_change", "hamming_distance": distance},
    )
    db.add(insight)
    db.flush()
    review = Review(
        user_id=current_snapshot.user_id,
        insight_id=insight.id,
        decision="pending",
        original_ai_text=insight.summary,
    )
    db.add(review)
    db.commit()
    db.refresh(change)
    logger.info(
        "Visual change detected and stored",
        extra={"change_id": change.id, "hamming_distance": distance},
    )
    return change


def detect_change_for_snapshot(
    db: Session,
    previous_snapshot: Optional[Snapshot],
    current_snapshot: Snapshot,
) -> Optional[Change]:
    """Compare `previous_snapshot` and `current_snapshot` by hash then noise-filtered diff.

    Creates and persists a Change record only when meaningful differences exist.
    """
    if previous_snapshot is None:
        return None

    existing = db.scalar(
        select(Change).where(Change.current_snapshot_id == current_snapshot.id)
    )
    if existing is not None:
        return existing

    if previous_snapshot.content_hash == current_snapshot.content_hash:
        return _maybe_create_visual_change(db, previous_snapshot, current_snapshot)

    diff_result = compute_meaningful_diff(
        previous_snapshot.content_text,
        current_snapshot.content_text,
    )
    if diff_result is None:
        visual = _maybe_create_visual_change(db, previous_snapshot, current_snapshot)
        if visual is not None:
            return visual
        logger.info(
            "Snapshot hash differed only by ignored noise; no change created",
            extra={
                "tracked_page_id": current_snapshot.tracked_page_id,
                "snapshot_id": current_snapshot.id,
            },
        )
        return None

    change = Change(
        user_id=current_snapshot.user_id,
        tracked_page_id=current_snapshot.tracked_page_id,
        previous_snapshot_id=previous_snapshot.id,
        current_snapshot_id=current_snapshot.id,
        diff_text=diff_result.diff_text,
        added_text=diff_result.added_text or None,
        removed_text=diff_result.removed_text or None,
        status="pending",
    )
    db.add(change)
    db.commit()
    db.refresh(change)

    logger.info(
        "Change detected and stored",
        extra={
            "change_id": change.id,
            "tracked_page_id": current_snapshot.tracked_page_id,
            "previous_snapshot_id": previous_snapshot.id,
            "current_snapshot_id": current_snapshot.id,
        },
    )
    return change
