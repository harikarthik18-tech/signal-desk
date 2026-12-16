"""Add price_observations table.

Revision ID: 0006_price_observations
Revises: 0005_screenshot_fields
Create Date: 2026-12-15 01:01:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0006_price_observations"
down_revision: Union[str, Sequence[str], None] = "0005_screenshot_fields"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "price_observations",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("competitor_id", sa.Integer(), nullable=False),
        sa.Column("tracked_page_id", sa.Integer(), nullable=False),
        sa.Column("snapshot_id", sa.Integer(), nullable=False),
        sa.Column("label", sa.String(length=128), nullable=False),
        sa.Column("currency", sa.String(length=8), nullable=False),
        sa.Column("amount", sa.Float(), nullable=False),
        sa.Column("context", sa.Text(), nullable=True),
        sa.Column("captured_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["competitor_id"], ["competitors.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["snapshot_id"], ["snapshots.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["tracked_page_id"], ["tracked_pages.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_price_observations_id", "price_observations", ["id"])
    op.create_index("ix_price_observations_user_id", "price_observations", ["user_id"])
    op.create_index("ix_price_observations_competitor_id", "price_observations", ["competitor_id"])
    op.create_index("ix_price_observations_tracked_page_id", "price_observations", ["tracked_page_id"])
    op.create_index("ix_price_observations_snapshot_id", "price_observations", ["snapshot_id"])


def downgrade() -> None:
    op.drop_index("ix_price_observations_snapshot_id", table_name="price_observations")
    op.drop_index("ix_price_observations_tracked_page_id", table_name="price_observations")
    op.drop_index("ix_price_observations_competitor_id", table_name="price_observations")
    op.drop_index("ix_price_observations_user_id", table_name="price_observations")
    op.drop_index("ix_price_observations_id", table_name="price_observations")
    op.drop_table("price_observations")
