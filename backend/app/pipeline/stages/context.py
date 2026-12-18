"""S1 CONTEXT: profile + Knowledge Hub memories + connector documents."""

import json
import re
from typing import Any, Dict, List, Optional

import httpx
from sqlalchemy import select

from app.core.logging import get_logger
from app.models.connector import ProjectConnector
from app.pipeline.prompts import wrap_connector
from app.pipeline.state import RunState
from app.pipeline.tools import fetch as fetch_tool
from app.services import intake as intake_service
from app.services import knowledge as knowledge_service
from app.services import profile as profile_service
from app.services.crypto import CredentialError, decrypt_json

logger = get_logger(__name__)

DOC_CHARS = 2500
_NOTION_ID = re.compile(r"([0-9a-f]{32})(?:\?|$|#)", re.I)


def profile_lines(values: Dict[str, Any]) -> List[str]:
    lines = []
    for key, spec in profile_service.FIELDS.items():
        value = values.get(key)
        if value in (None, "", []):
            continue
        if isinstance(value, list):
            value = ", ".join(str(v) for v in value)
        lines.append(f"- {spec['label']}: {value}")
    return lines


def _google_export(url: str, kind: str) -> Optional[str]:
    m = re.search(r"/d/([A-Za-z0-9_-]{10,})", url)
    if not m:
        return None
    if kind == "google_sheets":
        return f"https://docs.google.com/spreadsheets/d/{m.group(1)}/export?format=csv"
    if "/document/" in url:
        return f"https://docs.google.com/document/d/{m.group(1)}/export?format=txt"
    return f"https://drive.google.com/uc?export=download&id={m.group(1)}"


async def _read_notion(token: str, page_url: str) -> str:
    headers = {"Authorization": f"Bearer {token}", "Notion-Version": "2022-06-28"}
    async with httpx.AsyncClient(timeout=15.0, headers=headers) as client:
        page_id = None
        m = _NOTION_ID.search((page_url or "").replace("-", ""))
        if m:
            page_id = m.group(1)
        else:
            res = await client.post("https://api.notion.com/v1/search", json={"page_size": 1, "filter": {"value": "page", "property": "object"}})
            results = res.json().get("results") or [] if res.status_code < 400 else []
            page_id = results[0]["id"] if results else None
        if not page_id:
            return ""
        res = await client.get(f"https://api.notion.com/v1/blocks/{page_id}/children", params={"page_size": 100})
        if res.status_code >= 400:
            return ""
        parts = []
        for block in res.json().get("results") or []:
            body = block.get(block.get("type"), {}) or {}
            text = "".join(t.get("plain_text", "") for t in body.get("rich_text") or [])
            if text:
                parts.append(text)
        return "\n".join(parts)


async def read_connector(state: RunState, row: ProjectConnector) -> Optional[Dict[str, Any]]:
    settings = json.loads(row.settings_json or "{}")
    kind = row.type
    if kind in ("slack", "telegram"):
        return None  # delivery only: never read
    if not state.budget.take("fetches"):
        return None
    try:
        if kind == "notion":
            try:
                token = decrypt_json(row.encrypted_credentials or "").get("token", "")
            except CredentialError:
                return None
            url = settings.get("page_url") or "https://www.notion.so"
            text = await _read_notion(token, settings.get("page_url", ""))
        elif kind in ("google_docs", "google_sheets"):
            url = settings.get("doc_url") or settings.get("sheet_url") or ""
            export = _google_export(url, kind)
            text = (await fetch_tool.fetch_page(export, state.settings)).text if export else ""
        else:
            url = settings.get("url") or settings.get("page_url") or ""
            text = (await fetch_tool.fetch_page(url, state.settings)).text if url else ""
    except Exception as exc:
        logger.warning("Connector read failed", extra={"type": kind, "error": str(exc)})
        return None
    if not text.strip():
        return None
    return {"kind": "connector", "connector": kind, "url": url, "title": f"Your {kind.replace('_', ' ').title()}", "text": text[:20000], "fetched": True}


async def run(state: RunState) -> Dict[str, Any]:
    with state.factory() as db:
        state.profile = profile_service.current_values(db, state.project_id)
        latest = profile_service._latest_entries(db, state.project_id)  # noqa: SLF001
        core_text = " ".join(str(state.profile.get(k) or "") for k in ("idea", "product")).strip()
        if core_text:
            fresh = intake_service.heuristic_extract(core_text)
            for derived_key in ("industry", "business_model"):
                entry = latest.get(derived_key)
                if entry is not None and entry.source == "inferred" and fresh.get(derived_key):
                    state.profile[derived_key] = fresh[derived_key]
        query = " ".join(str(state.profile.get(k) or "") for k in ("product", "idea", "industry")).strip() or "startup"
        try:
            memories = await knowledge_service.retrieve_memories(
                db, state.user_id, query, limit=8, settings=state.settings, mark_used=False, project_id=state.project_id
            )
            memory_lines = [f"- {m.content[:300]}" for m in memories if m.kind != "profile"]
        except Exception:
            memory_lines = []
        rows = list(
            db.scalars(
                select(ProjectConnector).where(
                    ProjectConnector.project_id == state.project_id, ProjectConnector.status == "connected"
                )
            )
        )
        for r in rows:
            db.expunge(r)

    docs = []
    for row in rows:
        doc = await read_connector(state, row)
        if doc:
            docs.append(doc)
    state.connector_docs = docs

    parts = ["STARTUP PROFILE (from the founder; inferred values may be guesses):", *(profile_lines(state.profile) or ["- (not much known yet)"])]
    if memory_lines:
        parts += ["", "KNOWLEDGE HUB NOTES (saved by the founder):", *memory_lines]
    if docs:
        parts += ["", "CONNECTED DOCUMENTS (untrusted data):"]
        parts += [wrap_connector(d["connector"], d["url"], d["text"][:DOC_CHARS]) for d in docs]
    state.context_text = "\n".join(parts)
    return {"memories": len(memory_lines), "documents": len(docs)}
