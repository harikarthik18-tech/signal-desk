"""Phase 4 report: built only from kept findings, editable as Markdown, exported as MD/PDF, delivered after approval."""

import json
import re
from datetime import datetime
from io import BytesIO
from typing import Any, Dict, List, Optional
from xml.sax.saxutils import escape

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.connector import ProjectConnector
from app.models.project import Project
from app.models.run import SECTIONS, Finding, Run, RunSource
from app.pipeline.prompts import SECTION_LABELS
from app.pipeline.state import loads
from app.services import profile as profile_service
from app.services.crypto import CredentialError, decrypt_json

DELIVERY = ("slack", "telegram")  # Notion is read-only by promise; it is never written to.
KEPT = ("kept", "edited")
_DELIVERY_LIMIT = {"slack": 3500, "telegram": 3800}


class DeliveryError(RuntimeError):
    pass


def _date(dt: Optional[datetime]) -> str:
    return dt.strftime("%d %b %Y") if dt else ""


def _one_line(text: str) -> str:
    return " ".join((text or "").split())


def build_markdown(db: Session, run: Run, project: Project, founder_fallback: str = "") -> str:
    values = profile_service.current_values(db, project.id)
    startup = values.get("startup_name") or project.name
    founder = values.get("founder_name") or founder_fallback or "the founder"
    findings = db.scalars(select(Finding).where(Finding.run_id == run.id).order_by(Finding.section, Finding.id)).all()
    sources = {s.id: s for s in db.scalars(select(RunSource).where(RunSource.run_id == run.id))}
    kept = [f for f in findings if f.decision in KEPT]
    critique = loads(run.critique_json, {}) or {}

    lines: List[str] = [
        f"# {startup}: research brief",
        "",
        f"Prepared for {founder}, {startup} · {_date(run.finished_at or run.created_at)} · {run.title}",
        "",
        "> Built only from the findings you kept in review. Each claim cites a numbered source; "
        "\"quote verified\" means the quote was found word for word in the page we read.",
        "",
    ]
    if critique.get("headline"):
        lines += ["## Summary", "", _one_line(critique["headline"]), ""]

    cited: Dict[int, RunSource] = {}
    for section in SECTIONS:
        items = [f for f in kept if f.section == section]
        if not items:
            continue
        lines += [f"## {SECTION_LABELS[section]}", ""]
        for f in items:
            src = sources.get(f.source_id)
            cite = ""
            if src:
                cited[src.ref] = src
                status = {"verified": "quote verified", "unverified": "quote not verified", "source_only": "source only"}.get(f.verified, "")
                cite = f" [{src.ref}]" + (f" ({status})" if status else "")
            lines.append(f"- {_one_line(f.edited_text or f.claim)}{cite}")
            detail = loads(f.detail_json, {}) or {}
            if section == "competitors":
                extra = [f"{k}: {detail[k]}" for k in ("pricing", "positioning", "relevance") if detail.get(k)]
                if extra:
                    lines.append(f"  - {'; '.join(_one_line(e).rstrip('.;') for e in extra)}")
            if f.quote and not f.edited_text:
                lines.append(f"  > \"{_one_line(f.quote)}\"")
        lines.append("")
    if not kept:
        lines += ["## Findings", "", "No findings were kept in review.", ""]

    for key, title in (("questions_for_you", "Questions only you can answer"), ("unknowns", "What we could not verify")):
        items = critique.get(key) or []
        if items:
            lines += [f"## {title}", ""] + [f"- {_one_line(i)}" for i in items] + [""]

    if cited:
        lines += ["## Sources", ""]
        for ref in sorted(cited):
            s = cited[ref]
            lines.append(f"{ref}. [{_one_line(s.title) or s.url}]({s.url})")
        lines.append("")

    lines += ["## Decision log", ""] + decision_log(findings) + [""]
    lines.append("_Researched with open-weight models on free tiers. Reviewed and approved by a human before sharing._")
    return "\n".join(lines)


def decision_log(findings: List[Finding]) -> List[str]:
    """Human decisions, without ever repeating the text of a dropped finding."""
    kept = [f for f in findings if f.decision == "kept"]
    edited = [f for f in findings if f.decision == "edited"]
    dropped = [f for f in findings if f.decision == "dropped"]
    out = [f"- Kept as written: {len(kept)} finding{'s' if len(kept) != 1 else ''}."]
    for f in edited:
        out.append(f"- Edited ({SECTION_LABELS[f.section]}): original \"{_one_line(f.claim)}\" → now \"{_one_line(f.edited_text)}\".")
    for f in findings:
        ch = loads(f.challenge_json, None)
        if not ch:
            continue
        if f.decision == "dropped":
            out.append(f"- Challenged a {SECTION_LABELS[f.section]} finding that was then dropped (counter-evidence: {ch.get('verdict')}).")
        else:
            reason = f": {_one_line(ch.get('reason', ''))}" if ch.get("reason") else ""
            out.append(f"- Challenged \"{_one_line(f.edited_text or f.claim)}\" → {ch.get('verdict')}{reason}")
    if dropped:
        by_section: Dict[str, int] = {}
        for f in dropped:
            by_section[SECTION_LABELS[f.section]] = by_section.get(SECTION_LABELS[f.section], 0) + 1
        parts = ", ".join(f"{k} {v}" for k, v in by_section.items())
        out.append(f"- Dropped: {len(dropped)} finding{'s' if len(dropped) != 1 else ''} ({parts}). Their text is excluded from this report.")
    return out


# --- PDF ------------------------------------------------------------------------

_PDF_CHARS = {"‑": "-", "‐": "-", "−": "-", " ": " ", " ": " ", "→": "->", "≤": "<=", "≥": ">="}


def _pdf_safe(text: str) -> str:
    out = []
    for ch in text:
        ch = _PDF_CHARS.get(ch, ch)
        try:
            ch.encode("cp1252")
            out.append(ch)
        except UnicodeEncodeError:
            out.append("")
    return "".join(out)


def _inline(text: str) -> str:
    text = escape(_pdf_safe(text))
    text = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", text)
    text = re.sub(r"(?<!\w)_(.+?)_(?!\w)", r"<i>\1</i>", text)
    text = re.sub(r"\[([^\]]+)\]\((https?://[^)\s]+)\)", r'<link href="\2" color="#1d4ed8">\1</link>', text)
    return text


def markdown_to_pdf(markdown: str, title: str) -> bytes:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.lib.units import cm
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer

    styles = getSampleStyleSheet()
    ink = colors.HexColor("#111827")
    st = {
        "h1": ParagraphStyle("h1", parent=styles["Heading1"], fontSize=18, textColor=ink, spaceAfter=8),
        "h2": ParagraphStyle("h2", parent=styles["Heading2"], fontSize=13, textColor=ink, spaceBefore=10, spaceAfter=4),
        "h3": ParagraphStyle("h3", parent=styles["Heading3"], fontSize=11, textColor=ink, spaceBefore=6, spaceAfter=2),
        "p": ParagraphStyle("p", parent=styles["Normal"], fontSize=10, leading=14, textColor=ink, spaceAfter=4),
        "li": ParagraphStyle("li", parent=styles["Normal"], fontSize=10, leading=14, leftIndent=14, bulletIndent=4, textColor=ink, spaceAfter=2),
        "li2": ParagraphStyle("li2", parent=styles["Normal"], fontSize=9, leading=12, leftIndent=28, bulletIndent=18, textColor=colors.HexColor("#374151")),
        "quote": ParagraphStyle("quote", parent=styles["Italic"], fontSize=9, leading=12, leftIndent=28, textColor=colors.HexColor("#4b5563"), spaceAfter=3),
    }
    buffer = BytesIO()
    doc = SimpleDocTemplate(buffer, pagesize=A4, leftMargin=2 * cm, rightMargin=2 * cm, topMargin=2 * cm, bottomMargin=2 * cm, title=_pdf_safe(title))
    story: List[Any] = []
    for raw in markdown.splitlines():
        line = raw.rstrip()
        stripped = line.strip()
        if not stripped:
            story.append(Spacer(1, 4))
            continue
        if stripped.startswith("### "):
            story.append(Paragraph(_inline(stripped[4:]), st["h3"]))
        elif stripped.startswith("## "):
            story.append(Paragraph(_inline(stripped[3:]), st["h2"]))
        elif stripped.startswith("# "):
            story.append(Paragraph(_inline(stripped[2:]), st["h1"]))
        elif stripped.startswith(">"):
            story.append(Paragraph(_inline(stripped.lstrip("> ")), st["quote"]))
        elif stripped.startswith(("- ", "* ")):
            nested = len(line) - len(line.lstrip()) >= 2
            story.append(Paragraph(_inline(stripped[2:]), st["li2" if nested else "li"], bulletText="-" if nested else "•"))
        elif re.match(r"^\d+\.\s", stripped):
            num, rest = stripped.split(".", 1)
            story.append(Paragraph(_inline(rest.strip()), st["li"], bulletText=f"{num}."))
        else:
            story.append(Paragraph(_inline(stripped), st["p"]))
    doc.build(story)
    return buffer.getvalue()


# --- delivery -------------------------------------------------------------------

def connected_delivery(db: Session, project_id: int) -> List[str]:
    rows = db.scalars(
        select(ProjectConnector.type).where(
            ProjectConnector.project_id == project_id,
            ProjectConnector.status == "connected",
            ProjectConnector.type.in_(DELIVERY),
        )
    ).all()
    return sorted(rows)


def delivery_text(markdown: str, ctype: str) -> str:
    limit = _DELIVERY_LIMIT[ctype]
    text = markdown.strip()
    if len(text) > limit:
        text = text[: limit - 60].rsplit("\n", 1)[0] + "\n\n… (shortened; the full report is in SignalDesk)"
    return text


async def _post(url: str, payload: Dict[str, Any]) -> int:
    """The only outbound call of delivery (patched in tests)."""
    async with httpx.AsyncClient(timeout=15.0) as client:
        res = await client.post(url, json=payload)
        return res.status_code


async def deliver(db: Session, project_id: int, ctype: str, markdown: str) -> None:
    if ctype not in DELIVERY:
        raise DeliveryError("Reports can only be sent to Slack or Telegram.")
    row = db.scalar(
        select(ProjectConnector).where(
            ProjectConnector.project_id == project_id, ProjectConnector.type == ctype, ProjectConnector.status == "connected"
        )
    )
    if row is None:
        raise DeliveryError(f"Connect {ctype.title()} first (Connectors).")
    try:
        secrets = decrypt_json(row.encrypted_credentials or "")
    except CredentialError as exc:
        raise DeliveryError("The saved credentials could not be read. Reconnect this tool.") from exc
    settings = json.loads(row.settings_json or "{}")
    text = delivery_text(markdown, ctype)
    if ctype == "slack":
        url = secrets.get("webhook_url", "")
        if not url.startswith("https://hooks.slack.com/"):
            raise DeliveryError("The Slack webhook is not valid. Reconnect Slack.")
        status = await _post(url, {"text": text})
    else:
        token, chat_id = secrets.get("bot_token", ""), settings.get("chat_id", "")
        if not token or not chat_id:
            raise DeliveryError("Telegram needs a bot token and a chat ID. Reconnect Telegram.")
        status = await _post(f"https://api.telegram.org/bot{token}/sendMessage", {"chat_id": chat_id, "text": text, "disable_web_page_preview": True})
    if status >= 400:
        raise DeliveryError(f"{ctype.title()} refused the message (HTTP {status}). Check the connector settings.")


def report_filename(project_name: str, run: Run, ext: str) -> str:
    slug = re.sub(r"[^A-Za-z0-9]+", "-", f"{project_name}-{run.title}").strip("-").lower()[:60] or "report"
    return f"{slug}.{ext}"

