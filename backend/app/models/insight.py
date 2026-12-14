from datetime import datetime
from typing import TYPE_CHECKING, Any, Dict, Optional

from sqlalchemy import JSON, Boolean, DateTime, ForeignKey, Integer, String, Text, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.models.change import Change
    from app.models.review import Review


class Insight(Base):
    """AI-generated analysis and verified evidence quote for a detected change."""

    __tablename__ = "insights"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    change_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("changes.id", ondelete="CASCADE"), nullable=False, index=True
    )
    summary: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    category: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    importance: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    evidence_quote: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    is_verified: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    analysis_status: Mapped[str] = mapped_column(
        String(32), default="unanalyzed", nullable=False
    )
    model_used: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    original_ai_payload: Mapped[Optional[Dict[str, Any]]] = mapped_column(
        JSON().with_variant(JSONB(), "postgresql"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    change: Mapped["Change"] = relationship(back_populates="insights")
    review: Mapped[Optional["Review"]] = relationship(
        back_populates="insight", uselist=False, cascade="all, delete-orphan"
    )
