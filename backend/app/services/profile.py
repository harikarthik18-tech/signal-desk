"""Versioned startup profile: what SignalDesk knows about one project.

Each field change appends a version (said / inferred / connector / edited),
so "What I know" can show where every value came from, its history, and
restore any earlier value. Values are JSON (strings, numbers, lists).
"""

import json
import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.profile import ProjectProfileEntry
from app.models.project import Project

TEAM_BANDS = ("Just me", "2–5", "6–10", "11–50", "51–200", "200+")
STAGES = (
    "Idea",
    "Building MVP",
    "Launched, no revenue",
    "First revenue",
    "Growing (>€10k MRR)",
    "Funded",
)
ROLES = ("Founder/CEO", "Co-founder", "Product", "Marketing", "Other")
BUSINESS_MODELS = ("B2B", "B2C", "B2B2C", "Marketplace", "Other")

# Order = display order in "What I know". kind drives validation and the editor.
FIELDS: Dict[str, Dict[str, Any]] = {
    "startup_name": {"label": "Startup name", "kind": "text"},
    "idea": {"label": "The idea", "kind": "longtext"},
    "product": {"label": "Product", "kind": "text"},
    "industry": {"label": "Industry", "kind": "text"},
    "target_customer": {"label": "Target customer", "kind": "text"},
    "business_model": {"label": "Business model", "kind": "choice", "options": BUSINESS_MODELS},
    "region": {"label": "Main market", "kind": "text"},
    "stage": {"label": "Stage", "kind": "choice", "options": STAGES},
    "company_size_band": {"label": "Team size", "kind": "choice", "options": TEAM_BANDS},
    "employee_count": {"label": "Exact headcount", "kind": "number"},
    "founder_name": {"label": "Name on reports", "kind": "text"},
    "founder_role": {"label": "Your role", "kind": "choice", "options": ROLES},
    "website": {"label": "Website", "kind": "url"},
    "known_competitors": {"label": "Known competitors", "kind": "list"},
}

# Fields that describe the founder/team, not the idea: copied on "duplicate".
TEAM_FIELDS = ("company_size_band", "employee_count", "founder_name", "founder_role", "region")


class ProfileError(ValueError):
    pass


def band_for_count(count: int) -> str:
    if count <= 1:
        return "Just me"
    if count <= 5:
        return "2–5"
    if count <= 10:
        return "6–10"
    if count <= 50:
        return "11–50"
    if count <= 200:
        return "51–200"
    return "200+"


def _match_option(value: str, options) -> Optional[str]:
    v = re.sub(r"\s+", " ", value.strip().lower()).replace("-", "–")
    for opt in options:
        if v == opt.lower():
            return opt
    return None


def normalize(field: str, value: Any) -> Any:
    """Validate and clean one value for a field. ``None``/"" clears the field."""
    spec = FIELDS.get(field)
    if spec is None:
        raise ProfileError(f"Unknown profile field: {field}")
    if value is None or (isinstance(value, str) and not value.strip()):
        return None
    kind = spec["kind"]
    if kind == "list":
        items = value if isinstance(value, list) else re.split(r"\s*(?:,|;|\band\b)\s*", str(value))
        out: List[str] = []
        for item in items:
            text = re.sub(r"\s+", " ", str(item)).strip()[:80]
            if text and text.lower() not in {o.lower() for o in out}:
                out.append(text)
        return out[:12] or None
    if kind == "number":
        try:
            number = int(float(str(value).replace(",", "").strip()))
        except ValueError as exc:
            raise ProfileError(f"{spec['label']} must be a number.") from exc
        if number < 1 or number > 1_000_000:
            raise ProfileError(f"{spec['label']} must be between 1 and 1,000,000.")
        return number
    text = re.sub(r"\s+", " ", str(value)).strip()
    limit = 1000 if kind == "longtext" else 200
    text = text[:limit]
    if kind == "choice":
        # A known option is stored canonically; free text ("Other…") is kept as said.
        return _match_option(text, spec["options"]) or text
    if kind == "url":
        if not re.match(r"^https?://", text, re.I):
            text = "https://" + text
        if not re.match(r"^https?://[^\s/]+\.[^\s]+", text, re.I):
            raise ProfileError("That doesn't look like a website address.")
    return text


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(dt: Optional[datetime]) -> Optional[str]:
    if dt is None:
        return None
    return (dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)).isoformat()


def _decode(raw: Optional[str]) -> Any:
    if raw is None:
        return None
    try:
        return json.loads(raw)
    except ValueError:
        return raw


def _latest_entries(db: Session, project_id: int) -> Dict[str, ProjectProfileEntry]:
    rows = db.scalars(
        select(ProjectProfileEntry)
        .where(ProjectProfileEntry.project_id == project_id)
        .order_by(ProjectProfileEntry.field, ProjectProfileEntry.version.desc())
    ).all()
    latest: Dict[str, ProjectProfileEntry] = {}
    for row in rows:
        latest.setdefault(row.field, row)
    return latest


def current_values(db: Session, project_id: int) -> Dict[str, Any]:
    """Plain {field: value} for fields that currently have a value."""
    out = {}
    for field, entry in _latest_entries(db, project_id).items():
        value = _decode(entry.value)
        if value not in (None, "", []):
            out[field] = value
    return out


def get_profile(db: Session, project_id: int) -> List[Dict[str, Any]]:
    """Every field in display order, with value, origin and version."""
    latest = _latest_entries(db, project_id)
    out = []
    for field, spec in FIELDS.items():
        entry = latest.get(field)
        out.append(
            {
                "field": field,
                "label": spec["label"],
                "kind": spec["kind"],
                "options": list(spec.get("options", ())),
                "value": _decode(entry.value) if entry else None,
                "source": entry.source if entry else None,
                "confidence": entry.confidence if entry else None,
                "version": entry.version if entry else 0,
                "updated_at": _iso(entry.created_at) if entry else None,
            }
        )
    return out


def set_field(
    db: Session,
    project: Project,
    field: str,
    value: Any,
    *,
    source: str = "edited",
    confidence: float = 1.0,
    keep_said: bool = False,
) -> Optional[ProjectProfileEntry]:
    """Append a new version of ``field``. Returns None when nothing changed.

    ``keep_said``: an inferred/connector value never overwrites something the
    founder said or edited themselves.
    """
    clean = normalize(field, value)
    latest = db.scalar(
        select(ProjectProfileEntry)
        .where(ProjectProfileEntry.project_id == project.id, ProjectProfileEntry.field == field)
        .order_by(ProjectProfileEntry.version.desc())
        .limit(1)
    )
    if latest is not None:
        if keep_said and latest.source in ("said", "edited") and _decode(latest.value) not in (None, "", []):
            return None
        if _decode(latest.value) == clean and latest.source == source:
            return None
    entry = ProjectProfileEntry(
        project_id=project.id,
        field=field,
        value=None if clean is None else json.dumps(clean, ensure_ascii=False),
        source=source,
        confidence=max(0.0, min(1.0, float(confidence))),
        version=(latest.version + 1) if latest else 1,
        created_at=_now(),
    )
    db.add(entry)
    # Keep the band in step with an exact headcount.
    if field == "employee_count" and isinstance(clean, int):
        db.flush()
        set_field(db, project, "company_size_band", band_for_count(clean), source=source, confidence=confidence)
    db.flush()
    return entry


def history(db: Session, project_id: int, field: Optional[str] = None) -> List[Dict[str, Any]]:
    stmt = select(ProjectProfileEntry).where(ProjectProfileEntry.project_id == project_id)
    if field:
        if field not in FIELDS:
            raise ProfileError(f"Unknown profile field: {field}")
        stmt = stmt.where(ProjectProfileEntry.field == field)
    rows = db.scalars(stmt.order_by(ProjectProfileEntry.created_at.desc(), ProjectProfileEntry.id.desc())).all()
    return [
        {
            "field": r.field,
            "label": FIELDS.get(r.field, {}).get("label", r.field),
            "value": _decode(r.value),
            "source": r.source,
            "confidence": r.confidence,
            "version": r.version,
            "created_at": _iso(r.created_at),
        }
        for r in rows
    ]


def revert(db: Session, project: Project, field: str, version: int) -> ProjectProfileEntry:
    """Restore an earlier version as a new version (history is never rewritten)."""
    if field not in FIELDS:
        raise ProfileError(f"Unknown profile field: {field}")
    target = db.scalar(
        select(ProjectProfileEntry).where(
            ProjectProfileEntry.project_id == project.id,
            ProjectProfileEntry.field == field,
            ProjectProfileEntry.version == version,
        )
    )
    if target is None:
        raise ProfileError("That version does not exist.")
    latest_version = db.scalar(
        select(func.max(ProjectProfileEntry.version)).where(
            ProjectProfileEntry.project_id == project.id, ProjectProfileEntry.field == field
        )
    ) or 0
    entry = ProjectProfileEntry(
        project_id=project.id,
        field=field,
        value=target.value,
        source="edited",
        confidence=1.0,
        version=latest_version + 1,
        created_at=_now(),
    )
    db.add(entry)
    db.flush()
    return entry


def summary_line(values: Dict[str, Any]) -> str:
    """Short human summary used in memories and prompts."""
    parts = []
    if values.get("startup_name"):
        parts.append(str(values["startup_name"]))
    if values.get("idea"):
        parts.append(str(values["idea"]))
    for key in ("target_customer", "region", "stage", "company_size_band", "business_model"):
        if values.get(key):
            parts.append(f"{FIELDS[key]['label']}: {values[key]}")
    return " · ".join(parts)
