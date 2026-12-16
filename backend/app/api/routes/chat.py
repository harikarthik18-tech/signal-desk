from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.db.session import get_read_db
from app.models.user import User
from app.schemas.chat import ChatRequest, ChatResponse, ChatSourceResponse
from app.services.research_chat import answer_research_question

router = APIRouter(tags=["chat"])


@router.post("/api/chat", response_model=ChatResponse)
async def research_chat(
    payload: ChatRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_read_db),
) -> ChatResponse:
    """Answer a question strictly from the authenticated user's tracked data."""
    result = await answer_research_question(
        db,
        user_id=current_user.id,
        question=payload.question.strip(),
    )
    return ChatResponse(
        answer=result.answer,
        found=result.found,
        search_backend=result.search_backend,
        sources=[
            ChatSourceResponse(
                id=src.id,
                source_type=src.source_type,
                competitor_name=src.competitor_name,
                source_url=src.source_url,
                title=src.title,
                snippet=src.snippet,
                date=src.date,
                score=src.score,
            )
            for src in result.sources
        ],
        pii_guardrail=result.pii_guardrail,
    )
