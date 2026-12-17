"""Optional per-project connectors: what each one reads, never does, and needs.

Learning connectors are read-only sources the pipeline (Phase 3) uses as
context. Delivery connectors only ever send a report the founder approved
(Phase 4). Secrets are encrypted at rest and never returned to the browser.
"""

import json
import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from urllib.parse import urlparse

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.connector import ProjectConnector
from app.models.project import Project
from app.services.crypto import encrypt_json


class ConnectorError(ValueError):
    pass


def _url_rule(hosts: Optional[tuple] = None, label: str = "a link"):
    return {"kind": "url", "hosts": hosts, "label_hint": label}


CATALOG: Dict[str, Dict[str, Any]] = {
    "website": {
        "name": "Website",
        "purpose": "learn",
        "description": "Your landing page or site, so you don't have to explain the product.",
        "reads": "Your public pages: home, pricing, about.",
        "never": "Never logs in or changes anything on your site.",
        "fields": [
            {"key": "url", "label": "Website address", "placeholder": "https://yourstartup.com", "secret": False, "required": True, **_url_rule()},
        ],
    },
    "notion": {
        "name": "Notion",
        "purpose": "learn",
        "description": "Pitch notes and docs you already wrote.",
        "reads": "Only the pages you share with your Notion integration.",
        "never": "Never edits, deletes or creates pages.",
        "fields": [
            {"key": "token", "label": "Integration token", "placeholder": "secret_… or ntn_…", "secret": True, "required": True, "kind": "token"},
            {"key": "page_url", "label": "Page to read (optional)", "placeholder": "https://www.notion.so/…", "secret": False, "required": False, **_url_rule(("notion.so", "notion.site"), "a Notion page link")},
        ],
    },
    "google_docs": {
        "name": "Google Drive / Docs",
        "purpose": "learn",
        "description": "A pitch deck, one-pager or notes in Google Drive.",
        "reads": "One file you share as “Anyone with the link can view”.",
        "never": "Never sees the rest of your Drive and never edits the file.",
        "fields": [
            {"key": "doc_url", "label": "File link", "placeholder": "https://docs.google.com/document/d/…", "secret": False, "required": True, **_url_rule(("docs.google.com", "drive.google.com"), "a Google Docs or Drive link")},
        ],
    },
    "google_sheets": {
        "name": "Google Sheets",
        "purpose": "learn",
        "description": "Your metrics sheet (users, revenue, churn).",
        "reads": "One sheet you share as “Anyone with the link can view”.",
        "never": "Never edits the sheet.",
        "fields": [
            {"key": "sheet_url", "label": "Sheet link", "placeholder": "https://docs.google.com/spreadsheets/d/…", "secret": False, "required": True, **_url_rule(("docs.google.com",), "a Google Sheets link")},
        ],
    },
    "slack": {
        "name": "Slack",
        "purpose": "deliver",
        "description": "Post approved reports to a channel.",
        "reads": "Nothing. It can only post.",
        "never": "Never posts anything you have not approved.",
        "fields": [
            {"key": "webhook_url", "label": "Incoming webhook URL", "placeholder": "https://hooks.slack.com/services/…", "secret": True, "required": True, **_url_rule(("hooks.slack.com",), "a Slack incoming-webhook URL")},
        ],
    },
    "telegram": {
        "name": "Telegram",
        "purpose": "deliver",
        "description": "Receive approved reports in a Telegram chat.",
        "reads": "Nothing. It can only send.",
        "never": "Never sends anything you have not approved.",
        "fields": [
            {"key": "bot_token", "label": "Bot token (from @BotFather)", "placeholder": "123456:ABC…", "secret": True, "required": True, "kind": "token"},
            {"key": "chat_id", "label": "Chat ID", "placeholder": "e.g. 123456789", "secret": False, "required": True, "kind": "text"},
        ],
    },
    "linkedin": {
        "name": "LinkedIn page",
        "purpose": "learn",
        "description": "Your public company page.",
        "reads": "The public page only. No login.",
        "never": "Never posts or messages anyone.",
        "fields": [
            {"key": "page_url", "label": "Company page link", "placeholder": "https://www.linkedin.com/company/…", "secret": False, "required": True, **_url_rule(("linkedin.com",), "a LinkedIn link")},
        ],
    },
    "producthunt": {
        "name": "Product Hunt page",
        "purpose": "learn",
        "description": "Your launch page and its comments.",
        "reads": "The public page only. No login.",
        "never": "Never comments or upvotes.",
        "fields": [
            {"key": "page_url", "label": "Product link", "placeholder": "https://www.producthunt.com/products/…", "secret": False, "required": True, **_url_rule(("producthunt.com",), "a Product Hunt link")},
        ],
    },
}


def _iso(dt: Optional[datetime]) -> Optional[str]:
    if dt is None:
        return None
    return (dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)).isoformat()


def _clean_url(value: str, spec: Dict[str, Any]) -> str:
    text = value.strip()
    if not re.match(r"^https?://", text, re.I):
        text = "https://" + text
    parsed = urlparse(text)
    host = (parsed.hostname or "").lower()
    if parsed.scheme not in ("http", "https") or "." not in host or " " in text:
        raise ConnectorError(f"{spec['label']}: that doesn't look like a web address.")
    hosts = spec.get("hosts")
    if hosts and not any(host == h or host.endswith("." + h) for h in hosts):
        raise ConnectorError(f"{spec['label']}: please paste {spec.get('label_hint', 'a valid link')}.")
    return text


def _validate(ctype: str, values: Dict[str, Any], *, partial: bool) -> Dict[str, Dict[str, str]]:
    """Split submitted values into {'settings': {...}, 'secrets': {...}} after validation."""
    spec = CATALOG[ctype]
    settings: Dict[str, str] = {}
    secrets: Dict[str, str] = {}
    known = {f["key"] for f in spec["fields"]}
    unknown = set(values) - known
    if unknown:
        raise ConnectorError(f"Unknown setting(s): {', '.join(sorted(unknown))}")
    for f in spec["fields"]:
        raw = values.get(f["key"])
        text = "" if raw is None else str(raw).strip()
        if not text:
            if f["required"] and not partial:
                raise ConnectorError(f"{f['label']} is needed to connect {spec['name']}.")
            continue
        if f.get("kind") == "url":
            text = _clean_url(text, f)
        elif len(text) > 500:
            raise ConnectorError(f"{f['label']} is too long.")
        (secrets if f["secret"] else settings)[f["key"]] = text
    return {"settings": settings, "secrets": secrets}


def _hint(secrets: Dict[str, str]) -> Optional[str]:
    if not secrets:
        return None
    last = list(secrets.values())[0]
    return "••••" + last[-4:] if len(last) >= 8 else "••••"


def serialize(ctype: str, row: Optional[ProjectConnector]) -> Dict[str, Any]:
    spec = CATALOG[ctype]
    connected = row is not None and row.status == "connected"
    return {
        "type": ctype,
        "name": spec["name"],
        "purpose": spec["purpose"],
        "description": spec["description"],
        "reads": spec["reads"],
        "never": spec["never"],
        "fields": [
            {k: v for k, v in f.items() if k in ("key", "label", "placeholder", "secret", "required", "kind")}
            for f in spec["fields"]
        ],
        "status": "connected" if connected else "not_connected",
        "settings": json.loads(row.settings_json) if connected and row.settings_json else {},
        "has_credentials": bool(connected and row.encrypted_credentials),
        "credential_hint": row.credential_hint if connected else None,
        "connected_at": _iso(row.connected_at) if connected else None,
    }


def list_connectors(db: Session, project: Project) -> List[Dict[str, Any]]:
    rows = {
        r.type: r
        for r in db.scalars(select(ProjectConnector).where(ProjectConnector.project_id == project.id)).all()
    }
    return [serialize(t, rows.get(t)) for t in CATALOG]


def _require_type(ctype: str) -> None:
    if ctype not in CATALOG:
        raise ConnectorError(f"Unknown connector: {ctype}")


def connect(db: Session, project: Project, ctype: str, values: Dict[str, Any]) -> Dict[str, Any]:
    _require_type(ctype)
    parts = _validate(ctype, values, partial=False)
    row = db.scalar(
        select(ProjectConnector).where(ProjectConnector.project_id == project.id, ProjectConnector.type == ctype)
    )
    if row is None:
        row = ProjectConnector(project_id=project.id, type=ctype)
        db.add(row)
    row.status = "connected"
    row.settings_json = json.dumps(parts["settings"])
    row.encrypted_credentials = encrypt_json(parts["secrets"]) if parts["secrets"] else None
    row.credential_hint = _hint(parts["secrets"])
    row.scopes = "deliver" if CATALOG[ctype]["purpose"] == "deliver" else "read"
    row.connected_at = datetime.now(timezone.utc)
    db.flush()
    return serialize(ctype, row)


def update(db: Session, project: Project, ctype: str, values: Dict[str, Any]) -> Dict[str, Any]:
    """Edit settings in place; a secret is replaced only when a new one is given."""
    _require_type(ctype)
    row = db.scalar(
        select(ProjectConnector).where(
            ProjectConnector.project_id == project.id,
            ProjectConnector.type == ctype,
            ProjectConnector.status == "connected",
        )
    )
    if row is None:
        raise ConnectorError(f"{CATALOG[ctype]['name']} is not connected.")
    parts = _validate(ctype, values, partial=True)
    settings = json.loads(row.settings_json or "{}")
    for f in CATALOG[ctype]["fields"]:
        if not f["secret"] and f["key"] in values:
            if parts["settings"].get(f["key"]):
                settings[f["key"]] = parts["settings"][f["key"]]
            elif not f["required"]:
                settings.pop(f["key"], None)
    row.settings_json = json.dumps(settings)
    if parts["secrets"]:
        row.encrypted_credentials = encrypt_json(parts["secrets"])
        row.credential_hint = _hint(parts["secrets"])
    db.flush()
    return serialize(ctype, row)


def disconnect(db: Session, project: Project, ctype: str) -> Dict[str, Any]:
    _require_type(ctype)
    row = db.scalar(
        select(ProjectConnector).where(ProjectConnector.project_id == project.id, ProjectConnector.type == ctype)
    )
    if row is not None:
        db.delete(row)  # credentials are erased, not just hidden
        db.flush()
    return serialize(ctype, None)
