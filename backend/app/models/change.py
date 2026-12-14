from datetime import datetime
from typing import TYPE_CHECKING, List, Optional

from sqlalchemy import DateTime, ForeignKey, Integer, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.models.insight import Insight
    from app.models.tracked_page import TrackedPage


class Change(Base):
    """Detected meaningful diff between two snapshots of a tracked page."""

    __tablename__ = "changes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    tracked_page_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("tracked_pages.id", ondelete="CASCADE"), nullable=False, index=True
    )
    previous_snapshot_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("snapshots.id", ondelete="SET NULL"), nullable=True
    )
    current_snapshot_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("snapshots.id", ondelete="CASCADE"), nullable=False
    )
    diff_text: Mapped[str] = mapped_column(Text, nullable=False)
    added_text: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    removed_text: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(32), default="pending", nullable=False)
    detected_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    tracked_page: Mapped["TrackedPage"] = relationship(back_populates="changes")
    insights: Mapped[List["Insight"]] = relationship(
        back_populates="change", cascade="all, delete-orphan"
    )
