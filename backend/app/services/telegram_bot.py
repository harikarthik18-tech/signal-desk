"""Two-way Telegram bot for SignalDesk AI (account linking, notifications, review, Q&A, runs)."""

import asyncio
import base64
import hashlib
import hmac
import struct
import time
from typing import Any, Callable, Dict, List, Optional, Tuple

import httpx
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.logging import get_logger
from app.models.notification_log import NotificationLog
from app.models.project import Project
from app.models.run import Finding, Run
from app.models.user import User
from app.pipeline import chat, orchestrator
from app.pipeline.prompts import SECTION_LABELS
from app.pipeline.state import now
from app.services import run_report, run_review

logger = get_logger("signaldesk.telegram")

LINK_TTL_SECONDS = 15 * 60
_LINK_DOMAIN = b"signaldesk-tg-link-v1"
_ACTIVE_RUN_STATUSES = ("queued", "running")
_MSG_MAX_LEN = 3900

_bot_username_cache: Dict[str, str] = {}


class TelegramBotError(RuntimeError):
    """Raised when Telegram Bot API returns an error or is unreachable."""


# --- Link token helpers --------------------------------------------------------


def _link_key(settings: Settings) -> bytes:
    return hmac.new(settings.jwt_secret_key.encode("utf-8"), _LINK_DOMAIN, hashlib.sha256).digest()


def create_link_token(user_id: int, settings: Settings, ttl_seconds: int = LINK_TTL_SECONDS) -> str:
    """Create a compact URL-safe token (<= 64 chars, [A-Za-z0-9_-]) for Telegram deep linking."""
    exp = int(time.time()) + max(60, ttl_seconds)
    body = struct.pack(">QQ", int(user_id), exp)
    sig = hmac.new(_link_key(settings), body, hashlib.sha256).digest()[:12]
    return base64.urlsafe_b64encode(body + sig).decode("ascii").rstrip("=")


def verify_link_token(token: str, settings: Settings) -> Optional[int]:
    """Verify a Telegram deep-link token and return the owning user_id or None."""
    cleaned = (token or "").strip()
    if not cleaned or len(cleaned) > 64:
        return None
    try:
        padded = cleaned + "=" * (-len(cleaned) % 4)
        raw = base64.urlsafe_b64decode(padded.encode("ascii"))
    except Exception:
        return None
    if len(raw) != 28:
        return None
    body, sig = raw[:16], raw[16:]
    expected = hmac.new(_link_key(settings), body, hashlib.sha256).digest()[:12]
    if not hmac.compare_digest(sig, expected):
        return None
    user_id, exp = struct.unpack(">QQ", body)
    if exp < int(time.time()):
        return None
    return int(user_id)


# --- Telegram Bot API client ---------------------------------------------------


def _safe_error(exc: Exception, token: str) -> str:
    msg = str(exc) or exc.__class__.__name__
    return msg.replace(token, "***") if token else msg


async def tg_call(
    method: str,
    settings: Settings,
    *,
    payload: Optional[Dict[str, Any]] = None,
    timeout: float = 20.0,
) -> Any:
    """Invoke a Telegram Bot API method and return its `result` field."""
    token = (settings.telegram_bot_token or "").strip()
    if not token:
        raise TelegramBotError("TELEGRAM_BOT_TOKEN is not configured.")
    url = f"{settings.telegram_api_base.rstrip('/')}/bot{token}/{method}"
    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            if payload is None:
                resp = await client.get(url)
            else:
                resp = await client.post(url, json=payload)
    except httpx.HTTPError as exc:
        raise TelegramBotError(f"Telegram request failed: {_safe_error(exc, token)}") from exc
    if resp.status_code >= 400:
        detail = ""
        try:
            detail = str(resp.json().get("description") or "")
        except Exception:
            detail = resp.text[:200]
        raise TelegramBotError(f"Telegram API {resp.status_code}: {detail or 'request error'}")
    data = resp.json()
    if not data.get("ok"):
        raise TelegramBotError(str(data.get("description") or "Telegram API error"))
    return data.get("result")


async def resolve_bot_username(settings: Settings) -> Optional[str]:
    """Return configured Telegram bot username or look it up via getMe."""
    configured = (settings.telegram_bot_username or "").strip().lstrip("@")
    if configured:
        return configured
    token = (settings.telegram_bot_token or "").strip()
    if not token:
        return None
    if token in _bot_username_cache:
        return _bot_username_cache[token]
    try:
        me = await tg_call("getMe", settings, timeout=10.0)
    except TelegramBotError as exc:
        logger.warning("telegram getMe failed: %s", exc)
        return None
    username = str((me or {}).get("username") or "").lstrip("@")
    if username:
        _bot_username_cache[token] = username
    return username or None


def _split_chunks(text: str, limit: int = _MSG_MAX_LEN) -> List[str]:
    cleaned = (text or "").strip()
    if not cleaned:
        return []
    if len(cleaned) <= limit:
        return [cleaned]
    chunks: List[str] = []
    remaining = cleaned
    while remaining:
        if len(remaining) <= limit:
            chunks.append(remaining)
            break
        cut = remaining.rfind("\n", 0, limit)
        if cut < limit // 2:
            cut = remaining.rfind(" ", 0, limit)
        if cut <= 0:
            cut = limit
        chunks.append(remaining[:cut].rstrip())
        remaining = remaining[cut:].lstrip()
    return [c for c in chunks if c]


async def send_message(
    chat_id: str | int,
    text: str,
    settings: Settings,
    *,
    reply_markup: Optional[Dict[str, Any]] = None,
) -> Optional[Dict[str, Any]]:
    """Send a Telegram message, chunking long text cleanly and attaching inline keyboard to the final chunk."""
    chunks = _split_chunks(text)
    if not chunks:
        return None
    last_result: Optional[Dict[str, Any]] = None
    for idx, chunk in enumerate(chunks):
        body: Dict[str, Any] = {
            "chat_id": str(chat_id),
            "text": chunk,
            "disable_web_page_preview": True,
        }
        if reply_markup and idx == len(chunks) - 1:
            body["reply_markup"] = reply_markup
        last_result = await tg_call("sendMessage", settings, payload=body)
    return last_result


async def answer_callback(
    callback_id: str,
    settings: Settings,
    *,
    text: Optional[str] = None,
    show_alert: bool = False,
) -> None:
    if not callback_id:
        return
    body: Dict[str, Any] = {"callback_query_id": callback_id, "show_alert": show_alert}
    if text:
        body["text"] = text[:180]
    try:
        await tg_call("answerCallbackQuery", settings, payload=body, timeout=10.0)
    except TelegramBotError as exc:
        logger.debug("answerCallbackQuery failed: %s", exc)


async def set_webhook(url: str, settings: Settings) -> Dict[str, Any]:
    secret = settings.resolved_telegram_webhook_secret()
    if not secret:
        raise TelegramBotError("Webhook secret could not be resolved.")
    await tg_call(
        "setWebhook",
        settings,
        payload={
            "url": url,
            "secret_token": secret,
            "allowed_updates": ["message", "callback_query"],
        },
    )
    return {"url": url, "secret_configured": True}


async def delete_webhook(settings: Settings, *, drop_pending_updates: bool = False) -> bool:
    await tg_call(
        "deleteWebhook",
        settings,
        payload={"drop_pending_updates": drop_pending_updates},
    )
    return True


# --- User / Project / Run lookups (scoped strictly to linked user) -------------


def _find_user_by_chat(db: Session, chat_id: str) -> Optional[User]:
    return db.scalar(select(User).where(User.telegram_chat_id == str(chat_id), User.is_active.is_(True)))


def _latest_project(db: Session, user_id: int) -> Optional[Project]:
    return db.scalar(
        select(Project)
        .where(Project.user_id == user_id, Project.deleted_at.is_(None))
        .order_by(Project.last_opened_at.desc(), Project.updated_at.desc(), Project.id.desc())
        .limit(1)
    )


def _owned_run_with_project(
    db: Session, user_id: int, run_id: Optional[int] = None
) -> Optional[Tuple[Run, Project]]:
    stmt = (
        select(Run, Project)
        .join(Project, Project.id == Run.project_id)
        .where(Project.user_id == user_id, Project.deleted_at.is_(None), Run.deleted_at.is_(None))
    )
    if run_id is not None:
        stmt = stmt.where(Run.id == run_id)
    else:
        stmt = stmt.order_by(Run.created_at.desc(), Run.id.desc())
    row = db.execute(stmt.limit(1)).first()
    if row is None:
        return None
    return row[0], row[1]


def _owned_finding(db: Session, user_id: int, finding_id: int) -> Optional[Tuple[Finding, Run, Project]]:
    row = db.execute(
        select(Finding, Run, Project)
        .join(Run, Run.id == Finding.run_id)
        .join(Project, Project.id == Run.project_id)
        .where(
            Finding.id == finding_id,
            Project.user_id == user_id,
            Project.deleted_at.is_(None),
            Run.deleted_at.is_(None),
        )
        .limit(1)
    ).first()
    if row is None:
        return None
    return row[0], row[1], row[2]


def _next_pending_finding(db: Session, run_id: int) -> Optional[Finding]:
    return db.scalar(
        select(Finding)
        .where(Finding.run_id == run_id, Finding.decision == "pending")
        .order_by(Finding.id.asc())
        .limit(1)
    )


# --- Formatting helpers --------------------------------------------------------


def _run_summary_text(db: Session, run: Run, project: Project) -> Tuple[str, Dict[str, Any]]:
    c = run_review.counts(db, run.id)
    total = sum(c.values())
    verified_total = (
        db.scalar(
            select(func.count()).where(Finding.run_id == run.id, Finding.verified == "verified")
        )
        or 0
    )
    verified_pending = (
        db.scalar(
            select(func.count()).where(
                Finding.run_id == run.id, Finding.verified == "verified", Finding.decision == "pending"
            )
        )
        or 0
    )
    lines = [
        f"{project.name} — {run.title} (#{run.id})",
        f"Status: {run.status}",
        f"Findings: {total} total ({verified_total} quote-verified)",
        f"Review: {c['kept']} kept, {c['edited']} edited, {c['dropped']} dropped, {c['pending']} pending",
    ]
    if run.report_exported_at:
        lines.append("Report: exported (decisions locked)")
    elif run.report_approved_at:
        lines.append("Report: approved and ready")
    elif c["pending"] == 0 and total > 0:
        lines.append("Report: all findings reviewed (ready to approve)")

    buttons: List[List[Dict[str, str]]] = []
    if c["pending"] > 0:
        row = [{"text": "Review next", "callback_data": f"cb:rev:{run.id}"}]
        if verified_pending > 0:
            row.append({"text": f"Approve {verified_pending} verified", "callback_data": f"cb:bulk_ok:{run.id}"})
        buttons.append(row)
    elif total > 0 and run.report_approved_at is None:
        buttons.append([{"text": "Approve & view report", "callback_data": f"cb:approve_rep:{run.id}"}])
    markup = {"inline_keyboard": buttons} if buttons else {}
    return "\n".join(lines), markup


def _format_finding_card(db: Session, run: Run, finding: Finding) -> Tuple[str, Dict[str, Any]]:
    c = run_review.counts(db, run.id)
    total = sum(c.values())
    section_label = SECTION_LABELS.get(finding.section, finding.section)
    badge = {
        "verified": "Quote verified",
        "unverified": "Quote unverified",
        "source_only": "Source only",
    }.get(finding.verified, finding.verified)

    lines = [
        f"[{section_label}] ({badge}) — {c['pending']} pending / {total} total",
        "",
        finding.edited_text or finding.claim,
    ]
    if finding.quote:
        lines += ["", f'"{finding.quote[:450]}"']
    keyboard = {
        "inline_keyboard": [
            [
                {"text": "Keep", "callback_data": f"cb:keep:{finding.id}"},
                {"text": "Drop", "callback_data": f"cb:drop:{finding.id}"},
                {"text": "Challenge", "callback_data": f"cb:chal:{finding.id}"},
            ],
            [
                {"text": "Approve verified", "callback_data": f"cb:bulk_ok:{run.id}"},
                {"text": "Status", "callback_data": f"cb:status:{run.id}"},
            ],
        ]
    }
    return "\n".join(lines), keyboard


# --- Outbound run-completion notifications ------------------------------------


async def notify_run_finished(db: Session, run_id: int, settings: Settings) -> bool:
    """Send a deduplicated Telegram completion notice with review actions when a run finishes."""
    if not (settings.telegram_bot_token or "").strip():
        return False
    row = db.execute(
        select(Run, Project, User)
        .join(Project, Project.id == Run.project_id)
        .join(User, User.id == Project.user_id)
        .where(Run.id == run_id, Run.deleted_at.is_(None), Project.deleted_at.is_(None))
        .limit(1)
    ).first()
    if row is None:
        return False
    run, project, user = row
    if not user.telegram_chat_id or user.is_demo:
        return False

    existing = db.scalar(
        select(NotificationLog.id).where(
            NotificationLog.channel == "telegram",
            NotificationLog.ref_type == "run_done",
            NotificationLog.ref_id == run.id,
        )
    )
    if existing is not None:
        return False

    log_row = NotificationLog(
        user_id=user.id,
        channel="telegram",
        ref_type="run_done",
        ref_id=run.id,
    )
    db.add(log_row)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        return False

    summary_text, markup = _run_summary_text(db, run, project)
    header = "Research complete" if run.status == "completed" else f"Research finished ({run.status})"
    url = (settings.app_public_url or "").rstrip("/")
    footer = f"\nOpen in SignalDesk: {url}" if url else ""
    text = f"{header}\n\n{summary_text}{footer}"

    try:
        res = await send_message(user.telegram_chat_id, text, settings, reply_markup=markup or None)
        if res and res.get("message_id"):
            log_row.external_id = str(res["message_id"])
        db.commit()
        return True
    except Exception as exc:
        logger.warning("Failed sending Telegram run completion notice for run %s: %s", run_id, exc)
        db.rollback()
        return False


# --- Inbound command & callback handling --------------------------------------


def _help_text() -> str:
    return (
        "SignalDesk bot commands:\n"
        "/status — Latest run status and finding counts\n"
        "/review — Review next pending finding (Keep / Drop / Challenge)\n"
        "/approve — Keep all quote-verified pending findings\n"
        "/report — Approve and send your research brief\n"
        "/run [title] — Start a new research run on your active project\n"
        "/ask <question> — Ask about your latest research (or just type a question)\n"
        "/unlink — Disconnect this Telegram chat from SignalDesk"
    )


def _unlinked_text(settings: Settings) -> str:
    url = (settings.app_public_url or "").rstrip("/")
    where = f" ({url}/account)" if url else ""
    return (
        "This Telegram chat is not linked to a SignalDesk account yet.\n"
        f"Open Account in SignalDesk{where}, click Connect Telegram, and tap the link or send /link <token>."
    )


async def _send_next_finding_or_done(
    db: Session,
    chat_id: str,
    run: Run,
    project: Project,
    settings: Settings,
    *,
    prefix: str = "",
) -> None:
    nxt = _next_pending_finding(db, run.id)
    if nxt is None:
        summary_text, markup = _run_summary_text(db, run, project)
        body = f"{prefix}\n\nAll findings for {run.title} are reviewed!\n{summary_text}".strip()
        await send_message(chat_id, body, settings, reply_markup=markup or None)
        return
    card, markup = _format_finding_card(db, run, nxt)
    body = f"{prefix}\n\n{card}".strip()
    await send_message(chat_id, body, settings, reply_markup=markup)


async def _handle_link(
    db: Session, chat_id: str, token: str, settings: Settings
) -> None:
    if not token:
        user = _find_user_by_chat(db, chat_id)
        if user is not None:
            await send_message(
                chat_id,
                f"Linked to {user.email}.\n\n{_help_text()}",
                settings,
            )
        else:
            await send_message(chat_id, _unlinked_text(settings), settings)
        return

    user_id = verify_link_token(token, settings)
    if user_id is None:
        await send_message(
            chat_id,
            "That link token is invalid or expired. Generate a fresh link from SignalDesk Account.",
            settings,
        )
        return

    user = db.get(User, user_id)
    if user is None or not user.is_active or user.is_demo:
        await send_message(chat_id, "This account cannot be linked to Telegram.", settings)
        return

    # Ensure one chat_id is bound to at most one SignalDesk user at a time.
    others = db.scalars(select(User).where(User.telegram_chat_id == str(chat_id), User.id != user.id)).all()
    for other in others:
        other.telegram_chat_id = None

    user.telegram_chat_id = str(chat_id)
    db.commit()
    await send_message(
        chat_id,
        f"Connected to SignalDesk as {user.full_name or user.email}.\n\n{_help_text()}",
        settings,
    )


async def _handle_command(
    db: Session,
    chat_id: str,
    text: str,
    settings: Settings,
    *,
    spawn_run: Optional[Callable[[int], Any]] = None,
) -> None:
    parts = text.strip().split(None, 1)
    raw_cmd = parts[0].split("@", 1)[0].lower()
    arg = parts[1].strip() if len(parts) > 1 else ""

    if raw_cmd in ("/start", "/link"):
        await _handle_link(db, chat_id, arg, settings)
        return
    if raw_cmd == "/help":
        await send_message(chat_id, _help_text(), settings)
        return

    user = _find_user_by_chat(db, chat_id)
    if user is None:
        await send_message(chat_id, _unlinked_text(settings), settings)
        return

    if raw_cmd == "/unlink":
        user.telegram_chat_id = None
        db.commit()
        await send_message(chat_id, "Disconnected this Telegram chat from your SignalDesk account.", settings)
        return

    if raw_cmd == "/status":
        run_id = int(arg) if arg.isdigit() else None
        pair = _owned_run_with_project(db, user.id, run_id)
        if pair is None:
            await send_message(chat_id, "No research runs found yet. Send /run to start one.", settings)
            return
        msg, markup = _run_summary_text(db, pair[0], pair[1])
        await send_message(chat_id, msg, settings, reply_markup=markup or None)
        return

    if raw_cmd == "/review":
        run_id = int(arg) if arg.isdigit() else None
        pair = _owned_run_with_project(db, user.id, run_id)
        if pair is None:
            await send_message(chat_id, "No research runs found yet.", settings)
            return
        await _send_next_finding_or_done(db, chat_id, pair[0], pair[1], settings)
        return

    if raw_cmd == "/approve":
        if user.is_demo:
            await send_message(chat_id, "Demo accounts are read-only.", settings)
            return
        run_id = int(arg) if arg.isdigit() else None
        pair = _owned_run_with_project(db, user.id, run_id)
        if pair is None:
            await send_message(chat_id, "No research runs found yet.", settings)
            return
        run, project = pair
        try:
            kept_count = run_review.bulk(db, run, user.id, "approve_verified")
        except run_review.ReviewLocked as exc:
            await send_message(chat_id, str(exc), settings)
            return
        db.commit()
        await _send_next_finding_or_done(
            db,
            chat_id,
            run,
            project,
            settings,
            prefix=f"Approved {kept_count} quote-verified finding(s).",
        )
        return

    if raw_cmd == "/report":
        run_id = int(arg) if arg.isdigit() else None
        pair = _owned_run_with_project(db, user.id, run_id)
        if pair is None:
            await send_message(chat_id, "No research runs found yet.", settings)
            return
        run, project = pair
        c = run_review.counts(db, run.id)
        if sum(c.values()) == 0:
            await send_message(chat_id, "This run has no findings to report yet.", settings)
            return
        if c["pending"] > 0:
            await send_message(
                chat_id,
                f"{c['pending']} finding(s) still need review before building the report.",
                settings,
                reply_markup={"inline_keyboard": [[{"text": "Review next", "callback_data": f"cb:rev:{run.id}"}]]},
            )
            return
        if not run.report_md:
            run.report_md = run_report.build_markdown(db, run, project, founder_fallback=user.full_name or "")
            run.report_edited = False
            run.report_stale = False
        if not user.is_demo and run.report_approved_at is None:
            run.report_approved_at = now()
            run_review.audit(db, run.id, "report_approved", {"source": "telegram"})
        db.commit()
        await send_message(chat_id, run_report.delivery_text(run.report_md, "telegram"), settings)
        return

    if raw_cmd == "/run":
        if user.is_demo:
            await send_message(chat_id, "Demo accounts are read-only.", settings)
            return
        project = _latest_project(db, user.id)
        if project is None:
            await send_message(chat_id, "Create a project in SignalDesk first before starting a run.", settings)
            return
        active = db.scalar(
            select(Run.id).where(
                Run.project_id == project.id,
                Run.status.in_(_ACTIVE_RUN_STATUSES),
                Run.deleted_at.is_(None),
            )
        )
        if active is not None:
            await send_message(chat_id, f"Analysis #{active} is already running for {project.name}.", settings)
            return
        n = (db.scalar(select(func.count()).where(Run.project_id == project.id)) or 0) + 1
        title = (arg or f"Telegram Run #{n}").strip()[:200]
        run = Run(project_id=project.id, title=title, status="queued", plan_pause=False)
        db.add(run)
        db.flush()
        run_review.audit(db, run.id, "run_started", {"source": "telegram"})
        db.commit()
        db.refresh(run)
        if spawn_run is not None:
            spawn_run(run.id)
        await send_message(
            chat_id,
            f"Started '{run.title}' (#{run.id}) for {project.name}. I will notify you here when it finishes.",
            settings,
        )
        return

    question = arg if raw_cmd == "/ask" else text.strip()
    if raw_cmd.startswith("/") and raw_cmd != "/ask":
        await send_message(chat_id, f"Unknown command.\n\n{_help_text()}", settings)
        return
    if not question:
        await send_message(chat_id, "Ask a question after /ask, for example: /ask Who are my top competitors?", settings)
        return

    pair = _owned_run_with_project(db, user.id)
    if pair is None:
        await send_message(chat_id, "No completed research runs yet. Send /run to start your first analysis.", settings)
        return
    run, _project = pair
    reply = await chat.answer(db, run, question, settings)
    await send_message(chat_id, reply, settings)


async def _handle_callback(
    db: Session,
    callback: Dict[str, Any],
    settings: Settings,
) -> None:
    cb_id = str(callback.get("id") or "")
    msg = callback.get("message") or {}
    chat_id = str((msg.get("chat") or {}).get("id") or "")
    data = str(callback.get("data") or "")
    if not chat_id or not data:
        await answer_callback(cb_id, settings)
        return

    user = _find_user_by_chat(db, chat_id)
    if user is None:
        await answer_callback(cb_id, settings, text="Link your SignalDesk account first.", show_alert=True)
        return

    parts = data.split(":")
    if len(parts) != 3 or parts[0] != "cb" or not parts[2].isdigit():
        await answer_callback(cb_id, settings, text="Unsupported action.")
        return

    action, target_id = parts[1], int(parts[2])

    if action in ("keep", "drop", "chal"):
        if user.is_demo:
            await answer_callback(cb_id, settings, text="Demo accounts are read-only.", show_alert=True)
            return
        owned = _owned_finding(db, user.id, target_id)
        if owned is None:
            await answer_callback(cb_id, settings, text="Finding not found.", show_alert=True)
            return
        finding, run, project = owned

        if action in ("keep", "drop"):
            decision = "kept" if action == "keep" else "dropped"
            try:
                run_review.decide(db, run, finding, user.id, decision, None)
            except run_review.ReviewLocked as exc:
                await answer_callback(cb_id, settings, text=str(exc), show_alert=True)
                return
            db.commit()
            label = "Kept" if decision == "kept" else "Dropped"
            await answer_callback(cb_id, settings, text=label)
            await _send_next_finding_or_done(db, chat_id, run, project, settings, prefix=f"{label} finding #{finding.id}.")
            return

        await answer_callback(cb_id, settings, text="Checking counter-evidence...")
        try:
            res = await run_review.challenge(db, run, finding, settings)
        except run_review.ReviewLocked as exc:
            await send_message(chat_id, str(exc), settings)
            return
        db.commit()
        verdict = str(res.get("verdict") or "unclear").capitalize()
        reason = str(res.get("reason") or "Review the sources and decide.")
        sources = res.get("sources") or []
        src_lines = [f"- {s.get('title') or s.get('url')}: {s.get('url')}" for s in sources[:3]]
        lines = [f"Counter-evidence check ({verdict}): {reason}"] + src_lines
        card, markup = _format_finding_card(db, run, finding)
        await send_message(chat_id, "\n".join(lines) + "\n\n" + card, settings, reply_markup=markup)
        return

    pair = _owned_run_with_project(db, user.id, target_id)
    if pair is None:
        await answer_callback(cb_id, settings, text="Analysis not found.", show_alert=True)
        return
    run, project = pair

    if action == "status":
        await answer_callback(cb_id, settings)
        msg_text, markup = _run_summary_text(db, run, project)
        await send_message(chat_id, msg_text, settings, reply_markup=markup or None)
        return

    if action == "rev":
        await answer_callback(cb_id, settings)
        await _send_next_finding_or_done(db, chat_id, run, project, settings)
        return

    if action == "bulk_ok":
        if user.is_demo:
            await answer_callback(cb_id, settings, text="Demo accounts are read-only.", show_alert=True)
            return
        try:
            count = run_review.bulk(db, run, user.id, "approve_verified")
        except run_review.ReviewLocked as exc:
            await answer_callback(cb_id, settings, text=str(exc), show_alert=True)
            return
        db.commit()
        await answer_callback(cb_id, settings, text=f"Approved {count} verified")
        await _send_next_finding_or_done(
            db, chat_id, run, project, settings, prefix=f"Approved {count} quote-verified finding(s)."
        )
        return

    if action == "approve_rep":
        if user.is_demo:
            await answer_callback(cb_id, settings, text="Demo accounts are read-only.", show_alert=True)
            return
        c = run_review.counts(db, run.id)
        if c["pending"] > 0:
            await answer_callback(cb_id, settings, text=f"{c['pending']} findings still pending.", show_alert=True)
            return
        if not run.report_md:
            run.report_md = run_report.build_markdown(db, run, project, founder_fallback=user.full_name or "")
            run.report_edited = False
            run.report_stale = False
        if run.report_approved_at is None:
            run.report_approved_at = now()
            run_review.audit(db, run.id, "report_approved", {"source": "telegram"})
        db.commit()
        await answer_callback(cb_id, settings, text="Report approved")
        await send_message(chat_id, run_report.delivery_text(run.report_md, "telegram"), settings)
        return

    await answer_callback(cb_id, settings, text="Unsupported action.")


async def handle_update(
    db: Session,
    update: Dict[str, Any],
    settings: Settings,
    *,
    spawn_run: Optional[Callable[[int], Any]] = None,
) -> None:
    """Process a single Telegram Update object (message or callback_query)."""
    if "callback_query" in update and isinstance(update["callback_query"], dict):
        await _handle_callback(db, update["callback_query"], settings)
        return

    message = update.get("message")
    if not isinstance(message, dict):
        return
    chat_obj = message.get("chat") or {}
    chat_id = str(chat_obj.get("id") or "")
    text = (message.get("text") or "").strip()
    if not chat_id or not text:
        return

    if text.startswith("/"):
        await _handle_command(db, chat_id, text, settings, spawn_run=spawn_run)
        return

    # Plain-text Q&A routes to /ask
    user = _find_user_by_chat(db, chat_id)
    if user is None:
        await send_message(chat_id, _unlinked_text(settings), settings)
        return
    pair = _owned_run_with_project(db, user.id)
    if pair is None:
        await send_message(chat_id, "No completed research runs yet. Send /run to start your first analysis.", settings)
        return
    reply = await chat.answer(db, pair[0], text, settings)
    await send_message(chat_id, reply, settings)


def spawn_background_run(run_id: int, factory, settings: Settings) -> asyncio.Task:
    """Schedule orchestrator execution on the running asyncio event loop."""
    return asyncio.create_task(orchestrator.execute(run_id, factory=factory, settings=settings))
