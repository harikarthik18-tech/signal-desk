"""SignalDesk MCP server: use SignalDesk from Claude and other MCP clients.

Tools can ask the assistant, read pending findings and search the Knowledge
Hub. They cannot approve or reject anything: decisions stay with the founder
in the SignalDesk app or Telegram.

Config (environment variables):
  SIGNALDESK_API_URL   default http://127.0.0.1:8000
  SIGNALDESK_EMAIL     your SignalDesk login
  SIGNALDESK_PASSWORD  your SignalDesk password
"""

import os
from typing import Any, Dict, Optional

import httpx
from mcp.server.fastmcp import FastMCP

API = os.environ.get("SIGNALDESK_API_URL", "http://127.0.0.1:8000").rstrip("/")
mcp = FastMCP("signaldesk")
_token: Optional[str] = None


def _login(client: httpx.Client) -> str:
    email = os.environ.get("SIGNALDESK_EMAIL", "")
    password = os.environ.get("SIGNALDESK_PASSWORD", "")
    if not email or not password:
        raise RuntimeError("Set SIGNALDESK_EMAIL and SIGNALDESK_PASSWORD for the MCP server.")
    resp = client.post(f"{API}/api/auth/login", json={"email": email, "password": password})
    resp.raise_for_status()
    return resp.json()["access_token"]


def _request(method: str, path: str, **kwargs: Any) -> Any:
    global _token
    with httpx.Client(timeout=120.0) as client:
        for attempt in range(2):
            if not _token:
                _token = _login(client)
            resp = client.request(method, f"{API}{path}", headers={"Authorization": f"Bearer {_token}"}, **kwargs)
            if resp.status_code == 401 and attempt == 0:
                _token = None  # expired: log in again once
                continue
            resp.raise_for_status()
            return resp.json() if resp.content else None
    return None


@mcp.tool()
def ask_signaldesk(question: str, conversation_id: Optional[int] = None) -> Dict[str, Any]:
    """Ask the SignalDesk assistant. It uses the founder's knowledge, tracked competitors and the web.
    Pass conversation_id to continue an earlier conversation."""
    body: Dict[str, Any] = {"content": question}
    if conversation_id:
        body["conversation_id"] = conversation_id
    res = _request("POST", "/api/assistant/message", json=body)
    return {
        "conversation_id": res["conversation"]["id"],
        "answer": res["assistant_message"]["content"],
        "sources": res.get("sources", []),
        "learned": [m["content"] for m in res.get("learned", [])],
    }


@mcp.tool()
def pending_findings() -> list:
    """Competitor findings waiting for the founder's decision (read-only)."""
    rows = _request("GET", "/api/reviews", params={"decision": "pending"}) or []
    return [
        {
            "insight_id": r.get("insight_id"),
            "competitor": r.get("competitor_name"),
            "summary": r.get("summary"),
            "evidence": r.get("evidence_quote"),
            "url": r.get("source_url"),
        }
        for r in rows
    ]


@mcp.tool()
def search_knowledge(query: str = "") -> list:
    """Search what SignalDesk has learned about the founder's startup."""
    rows = _request("GET", "/api/knowledge/memories", params={"q": query} if query else {}) or []
    return [{"kind": r["kind"], "content": r["content"], "pinned": r["pinned"]} for r in rows[:50]]


@mcp.tool()
def recent_conversations(query: str = "") -> list:
    """List the founder's recent SignalDesk conversations."""
    rows = _request("GET", "/api/conversations", params={"q": query} if query else {}) or []
    return [{"id": r["id"], "title": r["title"], "updated_at": r["updated_at"]} for r in rows[:20]]


if __name__ == "__main__":
    mcp.run()
