"""Compare two analyses of a project: new, removed and changed findings per section."""

import re
from difflib import SequenceMatcher
from typing import Any, Dict, List, Tuple

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.run import SECTIONS, Finding, Run, RunSource
from app.pipeline.state import loads

MATCH = 0.55  # below this, two findings are about different things
SAME = 0.92  # text at or above this (and same evidence status): unchanged
SAME_SOURCE_BONUS = 0.3


def _norm(text: str) -> str:
    return re.sub(r"[^a-z0-9 ]+", " ", (text or "").lower()).strip()


def _items(db: Session, run: Run) -> List[Dict[str, Any]]:
    urls = {s.id: s.url for s in db.scalars(select(RunSource).where(RunSource.run_id == run.id))}
    out = []
    for f in db.scalars(select(Finding).where(Finding.run_id == run.id, Finding.decision != "dropped").order_by(Finding.id)):
        detail = loads(f.detail_json, {}) or {}
        out.append(
            {
                "id": f.id,
                "section": f.section,
                "text": f.edited_text or f.claim,
                "name": _norm(detail.get("name", "")) if f.section == "competitors" else "",
                "verified": f.verified,
                "decision": f.decision,
                "source_url": urls.get(f.source_id),
            }
        )
    return out


def _text_ratio(a: Dict[str, Any], b: Dict[str, Any]) -> float:
    return SequenceMatcher(None, _norm(a["text"]), _norm(b["text"])).ratio()


def _score(a: Dict[str, Any], b: Dict[str, Any]) -> float:
    """How likely two findings are about the same thing.

    Runs word the same fact differently, so text alone under-matches: the same competitor, or the same
    cited page, counts as strong evidence of a match. Whether it *changed* is decided on the text itself.
    """
    ratio = _text_ratio(a, b)
    if a["name"] and a["name"] == b["name"]:
        return max(ratio, 0.9)
    if a["source_url"] and a["source_url"] == b["source_url"]:
        return min(1.0, ratio + SAME_SOURCE_BONUS)
    return ratio


def _public(item: Dict[str, Any]) -> Dict[str, Any]:
    return {k: item[k] for k in ("id", "text", "verified", "decision", "source_url")}


def compare(db: Session, a: Run, b: Run) -> Dict[str, Any]:
    left, right = _items(db, a), _items(db, b)
    sections: Dict[str, Any] = {}
    totals = {"new": 0, "removed": 0, "changed": 0, "same": 0}
    for section in SECTIONS:
        A = [x for x in left if x["section"] == section]
        B = [x for x in right if x["section"] == section]
        pairs: List[Tuple[float, int, int]] = sorted(
            ((_score(x, y), i, j) for i, x in enumerate(A) for j, y in enumerate(B)), reverse=True
        )
        used_a, used_b, matched = set(), set(), []
        for score, i, j in pairs:
            if score < MATCH or i in used_a or j in used_b:
                continue
            used_a.add(i)
            used_b.add(j)
            matched.append((score, A[i], B[j]))
        changed = [
            {"before": _public(x), "after": _public(y)}
            for score, x, y in matched
            if _text_ratio(x, y) < SAME or x["verified"] != y["verified"]
        ]
        result = {
            "new": [_public(y) for j, y in enumerate(B) if j not in used_b],
            "removed": [_public(x) for i, x in enumerate(A) if i not in used_a],
            "changed": changed,
            "same": len(matched) - len(changed),
        }
        for k in ("new", "removed", "changed"):
            totals[k] += len(result[k])
        totals["same"] += result["same"]
        sections[section] = result
    meta = lambda r: {"id": r.id, "title": r.title, "created_at": r.created_at.isoformat() if r.created_at else None, "status": r.status}  # noqa: E731
    return {"a": meta(a), "b": meta(b), "sections": sections, "totals": totals}
