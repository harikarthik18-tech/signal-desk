"""Google Sheets export and Calendar meeting prep via a service account.

Share the spreadsheet (Editor) and the calendar ("See all event details") with
the service account's email. No end-user OAuth screen is needed.
"""

from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional
from urllib.parse import quote

from app.core.config import Settings, get_settings

SHEETS_SCOPE = "https://www.googleapis.com/auth/spreadsheets"
CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.readonly"


class GoogleError(RuntimeError):
    pass


def _key_file(cfg: Settings) -> Optional[Path]:
    raw = cfg.google_service_account_file.strip()
    if not raw:
        return None
    path = Path(raw)
    if not path.is_absolute():
        path = Path(__file__).resolve().parents[4] / raw  # relative to repo root
    return path if path.exists() else None


def sheets_enabled(settings: Optional[Settings] = None) -> bool:
    cfg = settings or get_settings()
    return bool(_key_file(cfg) and cfg.google_sheets_spreadsheet_id.strip())


def calendar_enabled(settings: Optional[Settings] = None) -> bool:
    cfg = settings or get_settings()
    return bool(_key_file(cfg) and cfg.google_calendar_id.strip())


def service_account_email(settings: Optional[Settings] = None) -> str:
    import json

    path = _key_file(settings or get_settings())
    if not path:
        return ""
    try:
        return str(json.loads(path.read_text(encoding="utf-8")).get("client_email") or "")
    except Exception:
        return ""


def _session(cfg: Settings, scope: str):
    from google.auth.transport.requests import AuthorizedSession
    from google.oauth2 import service_account

    path = _key_file(cfg)
    if not path:
        raise GoogleError("Set GOOGLE_SERVICE_ACCOUNT_FILE to a service-account JSON key.")
    creds = service_account.Credentials.from_service_account_file(str(path), scopes=[scope])
    return AuthorizedSession(creds)


def append_rows(rows: List[List[Any]], *, sheet: str = "SignalDesk", settings: Optional[Settings] = None,
                session=None) -> int:
    cfg = settings or get_settings()
    if not cfg.google_sheets_spreadsheet_id.strip():
        raise GoogleError("Set GOOGLE_SHEETS_SPREADSHEET_ID.")
    http = session or _session(cfg, SHEETS_SCOPE)
    sid = cfg.google_sheets_spreadsheet_id.strip()
    base = f"https://sheets.googleapis.com/v4/spreadsheets/{sid}"
    # Create the tab on first use; ignore "already exists".
    http.post(f"{base}:batchUpdate", json={"requests": [{"addSheet": {"properties": {"title": sheet}}}]})
    resp = http.post(
        f"{base}/values/{quote(sheet)}!A1:append",
        params={"valueInputOption": "USER_ENTERED", "insertDataOption": "INSERT_ROWS"},
        json={"values": [[str(c) if c is not None else "" for c in row] for row in rows]},
    )
    if resp.status_code >= 400:
        raise GoogleError(f"Sheets export failed (HTTP {resp.status_code}). Share the sheet with {service_account_email(cfg)}.")
    return len(rows)


def upcoming_events(days: int = 7, *, settings: Optional[Settings] = None, session=None) -> List[Dict[str, Any]]:
    cfg = settings or get_settings()
    if not cfg.google_calendar_id.strip():
        raise GoogleError("Set GOOGLE_CALENDAR_ID.")
    http = session or _session(cfg, CALENDAR_SCOPE)
    now = datetime.now(timezone.utc)
    resp = http.get(
        f"https://www.googleapis.com/calendar/v3/calendars/{quote(cfg.google_calendar_id.strip())}/events",
        params={
            "timeMin": now.isoformat(),
            "timeMax": (now + timedelta(days=days)).isoformat(),
            "singleEvents": "true",
            "orderBy": "startTime",
            "maxResults": 15,
        },
    )
    if resp.status_code >= 400:
        raise GoogleError(f"Calendar not readable (HTTP {resp.status_code}). Share it with {service_account_email(cfg)}.")
    out = []
    for ev in resp.json().get("items") or []:
        start = (ev.get("start") or {}).get("dateTime") or (ev.get("start") or {}).get("date")
        out.append({
            "id": ev.get("id"),
            "title": ev.get("summary") or "(no title)",
            "start": start,
            "description": (ev.get("description") or "")[:1500],
            "attendees": [a.get("email") for a in ev.get("attendees") or [] if a.get("email")][:20],
        })
    return out
