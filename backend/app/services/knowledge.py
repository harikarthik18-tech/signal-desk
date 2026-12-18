"""Knowledge Hub memory: store, adapt and retrieve what a founder has told us.

Adapting over time:
- A new fact that closely matches an existing one *replaces* it (newer wins),
  so the hub follows the founder's latest thinking instead of piling up.
- Retrieval favours relevance first, then recency and how often a memory
  helped; pinned memories always rank high.
- Past the per-user cap, the least useful unpinned memories are pruned.
"""

import json
import math
import re
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Iterable, List, Optional, Sequence

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.models.knowledge import Memory
from app.services.embeddings import cosine, embed_text

MEMORY_KINDS = ("profile", "goal", "preference", "competitor", "customer", "decision", "insight", "fact")

_STOP = frozenset(
    "a an and are as at be but by for from has have i in is it its me my of on or our so that the "
    "their them they this to was we were what when which who will with you your about into just "
    "more most also than then there these those very can could would should do does did not no".split()
)
_TOKEN = re.compile(r"[a-z0-9][a-z0-9+.-]*")


def tokens(text: str) -> set:
    out = set()
    for raw in _TOKEN.findall((text or "").lower()):
        t = raw.strip(".-")
        if len(t) < 3 or t in _STOP:
            continue
        # light stemming so "competitors" matches "competitor"
        for suffix in ("ies", "es", "s", "ing", "ed"):
            if len(t) > len(suffix) + 3 and t.endswith(suffix):
                t = t[: -len(suffix)] + ("y" if suffix == "ies" else "")
                break
        out.add(t)
    return out


def keyword_score(query_tokens: set, text: str) -> float:
    mem = tokens(text)
    if not query_tokens or not mem:
        return 0.0
    overlap = len(query_tokens & mem)
    return overlap / math.sqrt(len(query_tokens) * len(mem))


def _as_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _recency(mem: Memory, now: datetime) -> float:
    ref = _as_utc(mem.last_used_at) or _as_utc(mem.updated_at) or _as_utc(mem.created_at) or now
    days = max(0.0, (now - ref).total_seconds() / 86400)
    return math.exp(-days / 30.0)  # ~30-day memory half-life-ish decay


def _load_embedding(mem: Memory) -> Optional[List[float]]:
    if not mem.embedding:
        return None
    try:
        data = json.loads(mem.embedding)
        return data if isinstance(data, list) else None
    except Exception:
        return None


@dataclass
class ScoredMemory:
    memory: Memory
    score: float
    relevance: float


def rank_memories(
    memories: Sequence[Memory],
    query: str,
    query_embedding: Optional[List[float]],
    *,
    limit: int = 8,
    now: Optional[datetime] = None,
) -> List[ScoredMemory]:
    now = now or datetime.now(timezone.utc)
    q_tokens = tokens(query)
    scored: List[ScoredMemory] = []
    for mem in memories:
        sim = cosine(query_embedding, _load_embedding(mem))
        relevance = sim if sim is not None else keyword_score(q_tokens, f"{mem.kind} {mem.content}")
        threshold = 0.35 if sim is not None else 0.12
        if relevance < threshold and not mem.pinned:
            continue
        usefulness = min(1.0, math.log1p(mem.use_count or 0) / 3)
        score = relevance + 0.15 * _recency(mem, now) + 0.05 * usefulness + (0.25 if mem.pinned else 0)
        scored.append(ScoredMemory(mem, score, relevance))
    scored.sort(key=lambda s: s.score, reverse=True)
    return scored[:limit]


async def retrieve_memories(
    db: Session,
    user_id: int,
    query: str,
    *,
    limit: int = 8,
    settings: Optional[Settings] = None,
    mark_used: bool = True,
    project_id: Optional[int] = None,
) -> List[Memory]:
    """``project_id`` limits recall to that project's facts plus general ones."""
    stmt = select(Memory).where(Memory.user_id == user_id)
    if project_id is not None:
        stmt = stmt.where(project_scope(project_id))
    candidates = db.scalars(stmt.order_by(Memory.updated_at.desc()).limit(500)).all()
    if not candidates:
        return []
    q_emb = await embed_text(query, settings=settings)
    ranked = rank_memories(candidates, query, q_emb, limit=limit)
    picked = [r.memory for r in ranked]
    if mark_used and picked:
        now = datetime.now(timezone.utc)
        for mem in picked:
            mem.use_count = (mem.use_count or 0) + 1
            mem.last_used_at = now
        db.flush()
    return picked


def project_scope(project_id: int):
    """SQL filter: memories of this project, plus general (project-less) ones."""
    return or_(Memory.project_id == project_id, Memory.project_id.is_(None))


def _normalise_kind(kind: str) -> str:
    k = (kind or "").strip().lower()
    return k if k in MEMORY_KINDS else "fact"


async def remember(
    db: Session,
    user_id: int,
    content: str,
    *,
    kind: str = "fact",
    source: str = "conversation",
    conversation_id: Optional[int] = None,
    pinned: bool = False,
    settings: Optional[Settings] = None,
    project_id: Optional[int] = None,
) -> Optional[Memory]:
    """Store a fact, or update the closest existing fact if it says the same thing.

    With ``project_id`` the fact belongs to that project and only replaces
    facts of the same project, so one startup never overwrites another's.
    """
    cfg = settings or get_settings()
    text = re.sub(r"\s+", " ", (content or "")).strip()[:500]
    if len(text) < 4:
        return None
    kind = _normalise_kind(kind)
    emb = await embed_text(text, settings=cfg)

    same = select(Memory).where(Memory.user_id == user_id, Memory.kind == kind)
    if project_id is not None:
        same = same.where(Memory.project_id == project_id)
    existing = db.scalars(same.order_by(Memory.updated_at.desc()).limit(200)).all()
    new_tokens = tokens(text)
    best, best_sim = None, 0.0
    for mem in existing:
        sim = cosine(emb, _load_embedding(mem))
        if sim is None:
            sim = keyword_score(new_tokens, mem.content)
            limit = 0.7
        else:
            limit = 0.9
        if mem.content.strip().lower() == text.lower():
            sim, limit = 1.0, 0.0
        if sim >= limit and sim > best_sim:
            best, best_sim = mem, sim

    now = datetime.now(timezone.utc)
    if best is not None:
        best.content = text  # newer statement wins: the hub adapts
        best.embedding = json.dumps(emb) if emb else best.embedding
        best.updated_at = now
        best.conversation_id = conversation_id or best.conversation_id
        best.pinned = best.pinned or pinned
        db.flush()
        return best

    mem = Memory(
        user_id=user_id,
        project_id=project_id,
        kind=kind,
        content=text,
        source=source,
        conversation_id=conversation_id,
        embedding=json.dumps(emb) if emb else None,
        pinned=pinned,
        use_count=0,
        created_at=now,
        updated_at=now,
    )
    db.add(mem)
    db.flush()
    prune(db, user_id, cfg.knowledge_max_memories)
    return mem


def prune(db: Session, user_id: int, max_memories: int) -> int:
    total = db.scalar(select(func.count(Memory.id)).where(Memory.user_id == user_id)) or 0
    excess = total - max(10, max_memories)
    if excess <= 0:
        return 0
    victims = db.scalars(
        select(Memory)
        .where(Memory.user_id == user_id, Memory.pinned.is_(False))
        .order_by(Memory.use_count.asc(), Memory.updated_at.asc())
        .limit(excess)
    ).all()
    for v in victims:
        db.delete(v)
    db.flush()
    return len(victims)


def format_memories(memories: Iterable[Memory]) -> str:
    return "\n".join(f"- [{m.kind}] {m.content}" for m in memories)
