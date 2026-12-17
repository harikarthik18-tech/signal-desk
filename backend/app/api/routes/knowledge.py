"""Knowledge Hub + conversational assistant routes."""

import json
from datetime import datetime
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.config import get_settings
from app.db.session import get_db
from app.models.knowledge import Conversation, ConversationMessage, Memory
from app.models.user import User
from app.services.assistant import run_turn
from app.services.embeddings import resolve_provider
from app.services.knowledge import MEMORY_KINDS, remember
from app.services.pii_guard import guard_text

router = APIRouter(tags=["knowledge"])


# ----------------------------------------------------------------- schemas
class MessageRequest(BaseModel):
    content: str = Field(min_length=1, max_length=8000)
    conversation_id: Optional[int] = None
    profile: Optional[Dict[str, Any]] = None
    learn: bool = True


class ConversationPatch(BaseModel):
    title: str = Field(min_length=1, max_length=200)


class MemoryCreate(BaseModel):
    content: str = Field(min_length=3, max_length=500)
    kind: str = Field(default="fact", max_length=32)
    pinned: bool = False


class MemoryPatch(BaseModel):
    content: Optional[str] = Field(default=None, min_length=3, max_length=500)
    kind: Optional[str] = Field(default=None, max_length=32)
    pinned: Optional[bool] = None


# ----------------------------------------------------------------- helpers
def _iso(dt: Optional[datetime]) -> Optional[str]:
    return dt.isoformat() if dt else None


def _memory_out(m: Memory) -> Dict[str, Any]:
    return {
        "id": m.id,
        "kind": m.kind,
        "content": m.content,
        "source": m.source,
        "conversation_id": m.conversation_id,
        "pinned": bool(m.pinned),
        "use_count": m.use_count or 0,
        "has_embedding": bool(m.embedding),
        "created_at": _iso(m.created_at),
        "updated_at": _iso(m.updated_at),
        "last_used_at": _iso(m.last_used_at),
    }


def _message_out(m: ConversationMessage) -> Dict[str, Any]:
    try:
        meta = json.loads(m.meta) if m.meta else {}
    except Exception:
        meta = {}
    return {
        "id": m.id,
        "role": m.role,
        "content": m.content,
        "meta": meta,
        "created_at": _iso(m.created_at),
    }


def _own_conversation(db: Session, user: User, conversation_id: int) -> Conversation:
    conv = db.get(Conversation, conversation_id)
    if conv is None or conv.user_id != user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")
    return conv


def _own_memory(db: Session, user: User, memory_id: int) -> Memory:
    mem = db.get(Memory, memory_id)
    if mem is None or mem.user_id != user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Memory not found.")
    return mem


def _kind(kind: Optional[str]) -> str:
    k = (kind or "fact").strip().lower()
    if k not in MEMORY_KINDS:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"kind must be one of: {', '.join(MEMORY_KINDS)}",
        )
    return k


# ----------------------------------------------------------- conversations
@router.get("/api/conversations")
def list_conversations(
    q: str = Query(default="", max_length=200),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> List[Dict[str, Any]]:
    stmt = select(Conversation).where(Conversation.user_id == current_user.id)
    term = q.strip()
    if term:
        like = f"%{term}%"
        matching = select(ConversationMessage.conversation_id).where(ConversationMessage.content.ilike(like))
        stmt = stmt.where(or_(Conversation.title.ilike(like), Conversation.id.in_(matching)))
    convs = db.scalars(stmt.order_by(Conversation.updated_at.desc(), Conversation.id.desc()).limit(100)).all()
    if not convs:
        return []
    ids = [c.id for c in convs]
    counts = dict(
        db.execute(
            select(ConversationMessage.conversation_id, func.count(ConversationMessage.id))
            .where(ConversationMessage.conversation_id.in_(ids))
            .group_by(ConversationMessage.conversation_id)
        ).all()
    )
    last_rows = db.scalars(
        select(ConversationMessage)
        .where(ConversationMessage.conversation_id.in_(ids), ConversationMessage.role == "user")
        .order_by(ConversationMessage.id.desc())
    ).all()
    previews: Dict[int, str] = {}
    for row in last_rows:
        previews.setdefault(row.conversation_id, row.content[:160])
    return [
        {
            "id": c.id,
            "title": c.title,
            "preview": previews.get(c.id, ""),
            "message_count": int(counts.get(c.id, 0)),
            "created_at": _iso(c.created_at),
            "updated_at": _iso(c.updated_at),
        }
        for c in convs
    ]


@router.get("/api/conversations/{conversation_id}")
def get_conversation(
    conversation_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    conv = _own_conversation(db, current_user, conversation_id)
    messages = db.scalars(
        select(ConversationMessage)
        .where(ConversationMessage.conversation_id == conv.id)
        .order_by(ConversationMessage.id.asc())
    ).all()
    return {
        "id": conv.id,
        "title": conv.title,
        "created_at": _iso(conv.created_at),
        "updated_at": _iso(conv.updated_at),
        "messages": [_message_out(m) for m in messages],
    }


@router.patch("/api/conversations/{conversation_id}")
def rename_conversation(
    conversation_id: int,
    payload: ConversationPatch,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    conv = _own_conversation(db, current_user, conversation_id)
    conv.title = payload.title.strip()
    db.commit()
    return {"id": conv.id, "title": conv.title}


@router.delete("/api/conversations/{conversation_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_conversation(
    conversation_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    conv = _own_conversation(db, current_user, conversation_id)
    db.query(ConversationMessage).filter(ConversationMessage.conversation_id == conv.id).delete()
    db.query(Memory).filter(Memory.conversation_id == conv.id).update({Memory.conversation_id: None})
    db.delete(conv)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --------------------------------------------------------------- assistant
@router.post("/api/assistant/message")
async def send_message(
    payload: MessageRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    """Send one founder message; returns the reply and anything learned from it."""
    content = payload.content.strip()
    if not content:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Message is empty.")

    if payload.conversation_id:
        conv = _own_conversation(db, current_user, payload.conversation_id)
        created = False
    else:
        conv = Conversation(user_id=current_user.id, title=content[:60] or "New conversation")
        db.add(conv)
        db.flush()
        created = True

    turn = await run_turn(
        db,
        user_id=current_user.id,
        conversation=conv,
        message=content,
        profile=payload.profile,
        learn=payload.learn,
    )
    if turn is None:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="The AI model is unavailable right now. Your message was not sent; try again in a moment.",
        )

    user_content = turn.sanitized_message or content
    user_msg = ConversationMessage(conversation_id=conv.id, role="user", content=user_content)
    learned = [_memory_out(m) for m in turn.learned]
    meta: Dict[str, Any] = {
        "intent": turn.intent,
        "deliverable": turn.deliverable,
        "suggestions": turn.suggestions,
        "sources": turn.sources,
        "learned": learned,
        "profile_updates": turn.profile_updates,
        "used_memories": turn.used_memories,
    }
    if turn.pii_guardrail:
        meta["pii_guardrail"] = turn.pii_guardrail
    assistant_msg = ConversationMessage(
        conversation_id=conv.id, role="assistant", content=turn.reply, meta=json.dumps(meta)
    )
    db.add_all([user_msg, assistant_msg])
    if created and turn.title:
        conv.title = turn.title
    conv.updated_at = func.now()
    db.commit()
    db.refresh(user_msg)
    db.refresh(assistant_msg)
    db.refresh(conv)

    return {
        "conversation": {"id": conv.id, "title": conv.title, "created": created},
        "user_message": _message_out(user_msg),
        "assistant_message": _message_out(assistant_msg),
        "learned": learned,
        "profile_updates": turn.profile_updates,
        "competitors": turn.competitors,
        "intent": turn.intent,
        "deliverable": turn.deliverable,
        "suggestions": turn.suggestions,
        "sources": turn.sources,
        "pii_guardrail": turn.pii_guardrail,
    }


# ---------------------------------------------------------------- memories
@router.get("/api/knowledge/memories")
def list_memories(
    q: str = Query(default="", max_length=200),
    kind: str = Query(default="", max_length=32),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> List[Dict[str, Any]]:
    stmt = select(Memory).where(Memory.user_id == current_user.id)
    if kind.strip():
        stmt = stmt.where(Memory.kind == kind.strip().lower())
    if q.strip():
        stmt = stmt.where(Memory.content.ilike(f"%{q.strip()}%"))
    rows = db.scalars(stmt.order_by(Memory.pinned.desc(), Memory.updated_at.desc()).limit(500)).all()
    return [_memory_out(m) for m in rows]


@router.post("/api/knowledge/memories", status_code=status.HTTP_201_CREATED)
async def add_memory(
    payload: MemoryCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    mem_guard = guard_text(payload.content, surface="knowledge_memory_manual", allow_block=True)
    mem = await remember(
        db,
        current_user.id,
        mem_guard.sanitized_text,
        kind=_kind(payload.kind),
        source="manual",
        pinned=payload.pinned,
        allow_block=False,
    )
    if mem is None:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Memory is too short.")
    db.commit()
    db.refresh(mem)
    out = _memory_out(mem)
    if mem_guard.has_pii:
        out["pii_guardrail"] = mem_guard.to_summary()
    return out


@router.patch("/api/knowledge/memories/{memory_id}")
async def update_memory(
    memory_id: int,
    payload: MemoryPatch,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    mem = _own_memory(db, current_user, memory_id)
    guard_summary = None
    if payload.content is not None:
        from app.services.embeddings import embed_text

        mem_guard = guard_text(payload.content.strip(), surface="knowledge_memory_edit", allow_block=True)
        guard_summary = mem_guard.to_summary()
        mem.content = mem_guard.sanitized_text
        emb = await embed_text(mem.content)
        mem.embedding = json.dumps(emb) if emb else None
        mem.source = "edited"
    if payload.kind is not None:
        mem.kind = _kind(payload.kind)
    if payload.pinned is not None:
        mem.pinned = payload.pinned
    db.commit()
    db.refresh(mem)
    out = _memory_out(mem)
    if guard_summary:
        out["pii_guardrail"] = guard_summary
    return out


@router.delete("/api/knowledge/memories/{memory_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_memory(
    memory_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    mem = _own_memory(db, current_user, memory_id)
    db.delete(mem)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/api/knowledge/summary")
def knowledge_summary(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    uid = current_user.id
    conversations = db.scalar(select(func.count(Conversation.id)).where(Conversation.user_id == uid)) or 0
    messages = (
        db.scalar(
            select(func.count(ConversationMessage.id))
            .join(Conversation, Conversation.id == ConversationMessage.conversation_id)
            .where(Conversation.user_id == uid)
        )
        or 0
    )
    by_kind = dict(
        db.execute(
            select(Memory.kind, func.count(Memory.id)).where(Memory.user_id == uid).group_by(Memory.kind)
        ).all()
    )
    return {
        "conversations": int(conversations),
        "messages": int(messages),
        "memories": int(sum(by_kind.values())),
        "by_kind": {k: int(v) for k, v in by_kind.items()},
        "embedding_provider": resolve_provider(get_settings()),
    }
