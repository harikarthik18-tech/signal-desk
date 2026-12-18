"""Export approved work to a Notion database (internal integration token)."""

from typing import Any, Dict, List, Optional

import httpx

from app.core.config import Settings, get_settings

_API = "https://api.notion.com/v1"
_VERSION = "2022-06-28"


class NotionError(RuntimeError):
    pass


def is_enabled(settings: Optional[Settings] = None) -> bool:
    cfg = settings or get_settings()
    return bool(cfg.notion_token.strip() and cfg.notion_database_id.strip())


def _rich(text: str) -> List[Dict[str, Any]]:
    return [{"type": "text", "text": {"content": text[i : i + 1900]}} for i in range(0, len(text), 1900)] or [
        {"type": "text", "text": {"content": ""}}
    ]


def markdown_blocks(markdown: str, limit: int = 95) -> List[Dict[str, Any]]:
    """Minimal Markdown → Notion blocks (headings, bullets, numbered, paragraphs)."""
    blocks: List[Dict[str, Any]] = []
    for raw in (markdown or "").splitlines():
        line = raw.rstrip()
        if not line.strip() or set(line.strip()) <= {"-", "|", ":", " "}:
            continue
        kind, text = "paragraph", line
        for prefix, k in (("### ", "heading_3"), ("## ", "heading_2"), ("# ", "heading_1")):
            if line.startswith(prefix):
                kind, text = k, line[len(prefix):]
                break
        else:
            stripped = line.lstrip()
            if stripped[:2] in ("- ", "* "):
                kind, text = "bulleted_list_item", stripped[2:]
            elif stripped[:1].isdigit() and ". " in stripped[:4]:
                kind, text = "numbered_list_item", stripped.split(". ", 1)[1]
        text = text.replace("**", "")
        blocks.append({"object": "block", "type": kind, kind: {"rich_text": _rich(text)}})
        if len(blocks) >= limit:
            break
    return blocks


def export_page(title: str, markdown: str, *, settings: Optional[Settings] = None,
                client: Optional[httpx.Client] = None) -> str:
    cfg = settings or get_settings()
    if not is_enabled(cfg):
        raise NotionError("Set NOTION_TOKEN and NOTION_DATABASE_ID to export to Notion.")
    headers = {"Authorization": f"Bearer {cfg.notion_token.strip()}", "Notion-Version": _VERSION}
    owns = client is None
    http = client or httpx.Client(timeout=20.0)
    try:
        db = http.get(f"{_API}/databases/{cfg.notion_database_id.strip()}", headers=headers)
        if db.status_code >= 400:
            raise NotionError(f"Notion database not reachable (HTTP {db.status_code}). Share it with your integration.")
        props = db.json().get("properties") or {}
        title_prop = next((name for name, p in props.items() if p.get("type") == "title"), "Name")
        resp = http.post(
            f"{_API}/pages",
            headers=headers,
            json={
                "parent": {"database_id": cfg.notion_database_id.strip()},
                "properties": {title_prop: {"title": _rich(title[:200])}},
                "children": markdown_blocks(markdown),
            },
        )
        if resp.status_code >= 400:
            raise NotionError(f"Notion export failed (HTTP {resp.status_code}): {resp.text[:200]}")
        return str(resp.json().get("url") or "")
    finally:
        if owns:
            http.close()
