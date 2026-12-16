from datetime import datetime
from typing import TYPE_CHECKING, Optional

from sqlalchemy import DateTime, ForeignKey, Integer, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.models.tracked_page import TrackedPage


class Snapshot(Base):
    """Cleaned text snapshot of a tracked page at a point in time."""

    __tablename__ = "snapshots"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    tracked_page_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("tracked_pages.id", ondelete="CASCADE"), nullable=False, index=True
    )
    content_text: Mapped[str] = mapped_column(Text, nullable=False)
    content_hash: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    http_status: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    fetch_method: Mapped[str] = mapped_column(String(32), default="httpx", nullable=False)
    storage_key: Mapped[Optional[str]] = mapped_column(String(512), nullable=True)
    screenshot_path: Mapped[Optional[str]] = mapped_column(String(512), nullable=True)
    screenshot_hash: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    fetched_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    tracked_page: Mapped["TrackedPage"] = relationship(back_populates="snapshots")
