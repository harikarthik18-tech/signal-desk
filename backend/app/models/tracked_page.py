from datetime import datetime
from typing import TYPE_CHECKING, List, Optional

from sqlalchemy import Boolean, DateTime, ForeignKey, Index, Integer, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.models.change import Change
    from app.models.competitor import Competitor
    from app.models.snapshot import Snapshot


class TrackedPage(Base):
    """Public competitor URL monitored for changes."""

    __tablename__ = "tracked_pages"
    __table_args__ = (
        Index(
            "uq_tracked_pages_competitor_url",
            "competitor_id",
            "url",
            unique=True,
            mysql_length={"url": 512},
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    competitor_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("competitors.id", ondelete="CASCADE"), nullable=False, index=True
    )
    url: Mapped[str] = mapped_column(String(2048), nullable=False)
    page_type: Mapped[str] = mapped_column(String(64), default="general", nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    last_status: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    last_warning: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    last_checked_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    competitor: Mapped["Competitor"] = relationship(back_populates="tracked_pages")
    snapshots: Mapped[List["Snapshot"]] = relationship(
        back_populates="tracked_page", cascade="all, delete-orphan"
    )
    changes: Mapped[List["Change"]] = relationship(
        back_populates="tracked_page", cascade="all, delete-orphan"
    )
