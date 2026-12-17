from datetime import datetime
from typing import Optional

from sqlalchemy import DateTime, ForeignKey, Integer, String, Text, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class ProjectConnector(Base):
    """An optional tool connected to one project.

    ``settings_json`` holds non-secret choices (which page, which sheet, a
    public URL). ``encrypted_credentials`` holds secrets (tokens, webhook
    URLs) encrypted with Fernet; they are never sent back to the browser.
    """

    __tablename__ = "project_connectors"
    __table_args__ = (UniqueConstraint("project_id", "type", name="uq_project_connector_type"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    project_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True
    )
    type: Mapped[str] = mapped_column(String(32), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="connected")
    settings_json: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    encrypted_credentials: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    credential_hint: Mapped[Optional[str]] = mapped_column(String(16), nullable=True)
    scopes: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    connected_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )
