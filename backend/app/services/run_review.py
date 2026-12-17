"""Phase 4 checkpoint: Keep / Edit / Drop / Challenge every finding before a report exists."""

from typing import Any, Dict, Optional

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.models.run import Finding, Run, RunEvent
from app.pipeline import llm
from app.pipeline.prompts import CHALLENGE_SYSTEM, challenge_user, wrap_source
from app.pipeline.stages.plan import light
from app.pipeline.state import dumps, loads, now
from app.pipeline.tools import search as search_tool

DECISIONS = ("pending", "kept", "edited", "dropped")
KEPT = ("kept", "edited")


class ReviewLocked(RuntimeError):
    """Decisions are frozen once the report has been exported."""


def audit(db: Session, run_id: int, type_: str, payload: Dict[str, Any]) -> None:
    db.add(RunEvent(run_id=run_id, type=type_, payload=dumps(payload)))


def counts(db: Session, run_id: int) -> Dict[str, int]:
    rows = dict(db.execute(select(Finding.decision, func.count()).where(Finding.run_id == run_id).group_by(Finding.decision)).all())
    return {d: int(rows.get(d, 0)) for d in DECISIONS}


def _after_change(db: Session, run: Run) -> None:
    """Keep review state and the report draft in step with the decisions."""
    db.flush()
    c = counts(db, run.id)
    run.reviewed_at = now() if c["pending"] == 0 and sum(c.values()) else None
    run.report_approved_at = None  # any change needs a fresh approval before delivery
    if run.report_edited:
        run.report_stale = True
    else:
        run.report_md = None  # regenerated from the decisions on next open


def _check_open(run: Run) -> None:
    if run.report_exported_at is not None:
        raise ReviewLocked("The report was exported, so these decisions are final. Start a new analysis to change them.")


def decide(db: Session, run: Run, finding: Finding, user_id: int, decision: Optional[str], edited_text: Optional[str]) -> Finding:
    """Set a decision. Editing keeps the original claim; saving the original text again undoes the edit."""
    _check_open(run)
    before = finding.decision
    if edited_text is not None:
        text = " ".join(edited_text.split())[:1000]
        if not text:
            raise ValueError("The edited text is empty.")
        finding.edited_text = text if text != finding.claim else None
        decision = "edited" if finding.edited_text else "kept"
    elif decision == "kept" and finding.edited_text:
        decision = "edited"
    if decision not in DECISIONS:
        raise ValueError("Unknown decision.")
    finding.decision = decision
    finding.decided_by = None if decision == "pending" else user_id
    finding.decided_at = None if decision == "pending" else now()
    payload: Dict[str, Any] = {"finding_id": finding.id, "section": finding.section, "from": before, "to": decision}
    if decision == "edited":
        payload.update({"original": finding.claim, "edited": finding.edited_text})
    audit(db, run.id, "decision", payload)
    _after_change(db, run)
    return finding


def bulk(db: Session, run: Run, user_id: int, action: str) -> int:
    """approve_verified: keep every pending ✅ finding. keep_pending: keep everything still pending."""
    _check_open(run)
    stmt = select(Finding).where(Finding.run_id == run.id, Finding.decision == "pending")
    if action == "approve_verified":
        stmt = stmt.where(Finding.verified == "verified")
    elif action != "keep_pending":
        raise ValueError("Unknown review action.")
    rows = db.scalars(stmt).all()
    for f in rows:
        f.decision, f.decided_by, f.decided_at = "kept", user_id, now()
    audit(db, run.id, "bulk_decision", {"action": action, "count": len(rows), "finding_ids": [f.id for f in rows]})
    _after_change(db, run)
    return len(rows)


async def challenge(db: Session, run: Run, finding: Finding, settings: Settings) -> Dict[str, Any]:
    """One counter-evidence search + one small-model judgement. Never changes the decision by itself."""
    _check_open(run)
    claim = finding.edited_text or finding.claim
    res = await search_tool.web_search(f"{claim[:150]} criticism OR contradicts OR evidence against", settings, limit=4)
    items = (res.get("results") or [])[:4]
    sources = [{"ref": i + 1, "title": r.get("title") or r["url"], "url": r["url"], "text": r.get("content") or ""} for i, r in enumerate(items)]
    result: Dict[str, Any] = {"verdict": "unclear", "reason": "", "sources": [{"title": s["title"], "url": s["url"]} for s in sources], "at": now().isoformat()}
    if not sources:
        result["reason"] = "A fresh search found nothing for or against this claim."
    else:
        block = "\n\n".join(wrap_source(s["ref"], s["url"], s["title"], s["text"][:1200]) for s in sources)
        data = await llm.complete_json(CHALLENGE_SYSTEM, challenge_user(claim, block), light(settings), llm.Budget(max_calls=2))
        if data and data.get("verdict") in ("supports", "contradicts", "unclear"):
            result["verdict"] = data["verdict"]
            result["reason"] = " ".join(str(data.get("reason") or "").split())[:400]
            try:
                ref = int(data.get("source") or 0)
            except (TypeError, ValueError):
                ref = 0
            if 1 <= ref <= len(sources):
                result["best_source"] = {"title": sources[ref - 1]["title"], "url": sources[ref - 1]["url"]}
        else:
            result["reason"] = "The AI is unavailable right now; read the sources below and decide."
    finding.challenge_json = dumps(result)
    audit(db, run.id, "challenge", {"finding_id": finding.id, "verdict": result["verdict"]})
    return result


def challenge_of(finding: Finding) -> Optional[Dict[str, Any]]:
    return loads(finding.challenge_json, None)
