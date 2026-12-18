"""Shared state for one pipeline execution plus small DB helpers.

Every helper opens its own short session so progress is committed (and
visible to the live stream) as soon as it happens.
"""

import json
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Callable, Dict, List, Optional

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.models.run import SECTIONS, Finding, Run, RunEvent, RunSource
from app.pipeline.llm import Budget

STAGES = ("context", "plan", "research", "analyze", "verify", "critique")


def now() -> datetime:
    return datetime.now(timezone.utc)


def loads(raw: Optional[str], default: Any) -> Any:
    if not raw:
        return default
    try:
        return json.loads(raw)
    except ValueError:
        return default


def dumps(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, default=str)


@dataclass
class RunState:
    run_id: int
    project_id: int
    user_id: int
    settings: Settings
    factory: Callable[[], Session]
    budget: Budget = field(default_factory=Budget)
    sections: List[str] = field(default_factory=lambda: list(SECTIONS))
    profile: Dict[str, Any] = field(default_factory=dict)
    context_text: str = ""
    connector_docs: List[Dict[str, Any]] = field(default_factory=list)
    plan: Dict[str, Any] = field(default_factory=dict)
    # Restrict research to these queries (competitor add-on); None = the whole plan.
    only_queries: Optional[List[Dict[str, Any]]] = None
    keep_sources: bool = False

    # -- persistence ---------------------------------------------------------
    def emit(self, type_: str, payload: Dict[str, Any]) -> None:
        with self.factory() as db:
            db.add(RunEvent(run_id=self.run_id, type=type_, payload=dumps(payload)))
            db.commit()

    def update_json(self, column: str, key: str, value: Dict[str, Any]) -> None:
        with self.factory() as db:
            run = db.get(Run, self.run_id)
            data = loads(getattr(run, column), {})
            data[key] = {**data.get(key, {}), **value}
            setattr(run, column, dumps(data))
            db.commit()

    def set_run(self, **fields: Any) -> None:
        with self.factory() as db:
            run = db.get(Run, self.run_id)
            for k, v in fields.items():
                setattr(run, k, v)
            db.commit()

    def stage(self, name: str, status: str, **extra: Any) -> None:
        self.update_json("stage_status_json", name, {"status": status, **extra})
        self.emit("stage", {"stage": name, "status": status, **extra})

    def section(self, name: str, status: str, **extra: Any) -> None:
        self.update_json("sections_json", name, {"status": status, **extra})
        self.emit("section", {"section": name, "status": status, **{k: v for k, v in extra.items() if k != "note"}})

    def save_budget(self) -> None:
        with self.factory() as db:
            run = db.get(Run, self.run_id)
            run.calls = (run.calls or 0) + self.budget.calls
            run.searches = (run.searches or 0) + self.budget.searches
            run.fetches = (run.fetches or 0) + self.budget.fetches
            run.tokens = (run.tokens or 0) + self.budget.tokens
            db.commit()

    # -- sources & findings --------------------------------------------------
    def clear_sources(self) -> None:
        with self.factory() as db:
            db.execute(delete(Finding).where(Finding.run_id == self.run_id))
            db.execute(delete(RunSource).where(RunSource.run_id == self.run_id))
            db.commit()

    def clear_findings(self, sections: List[str]) -> None:
        with self.factory() as db:
            db.execute(delete(Finding).where(Finding.run_id == self.run_id, Finding.section.in_(sections)))
            db.commit()

    def add_sources(self, items: List[Dict[str, Any]]) -> List[RunSource]:
        """Insert sources (deduplicated by URL within the run) and give each its [n]."""
        with self.factory() as db:
            existing = {s.url: s for s in db.scalars(select(RunSource).where(RunSource.run_id == self.run_id))}
            next_ref = (db.scalar(select(func.max(RunSource.ref)).where(RunSource.run_id == self.run_id)) or 0) + 1
            for item in items:
                url = str(item.get("url") or "")[:1024]
                if not url:
                    continue
                sections = sorted(set(item.get("sections") or []))
                row = existing.get(url)
                if row:
                    merged = sorted(set((row.sections or "").split(",")) | set(sections) - {""})
                    row.sections = ",".join(merged)[:120]
                    if item.get("text") and not row.text:
                        row.text, row.fetched = item["text"], bool(item.get("fetched"))
                    continue
                row = RunSource(
                    run_id=self.run_id,
                    ref=next_ref,
                    kind=item.get("kind", "web"),
                    url=url,
                    title=str(item.get("title") or url)[:300],
                    snippet=(item.get("snippet") or "")[:1000],
                    text=item.get("text") or item.get("snippet") or "",
                    sections=",".join(sections)[:120],
                    fetched=bool(item.get("fetched")),
                )
                db.add(row)
                existing[url] = row
                next_ref += 1
            db.commit()
            rows = list(db.scalars(select(RunSource).where(RunSource.run_id == self.run_id).order_by(RunSource.ref)))
            for r in rows:
                db.expunge(r)
            return rows

    def sources(self) -> List[RunSource]:
        with self.factory() as db:
            rows = list(db.scalars(select(RunSource).where(RunSource.run_id == self.run_id).order_by(RunSource.ref)))
            for r in rows:
                db.expunge(r)
            return rows
