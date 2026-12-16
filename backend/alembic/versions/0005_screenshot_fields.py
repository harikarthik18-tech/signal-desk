"""Add screenshot_path/screenshot_hash to snapshots.

Revision ID: 0005_screenshot_fields
Revises: 0004_review_events
Create Date: 2026-12-15 01:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0005_screenshot_fields"
down_revision: Union[str, Sequence[str], None] = "0004_review_events"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("snapshots", sa.Column("screenshot_path", sa.String(length=512), nullable=True))
    op.add_column("snapshots", sa.Column("screenshot_hash", sa.String(length=32), nullable=True))


def downgrade() -> None:
    op.drop_column("snapshots", "screenshot_hash")
    op.drop_column("snapshots", "screenshot_path")
