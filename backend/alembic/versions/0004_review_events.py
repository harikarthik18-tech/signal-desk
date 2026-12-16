"""Add immutable review_events audit table.

Revision ID: 0004_review_events
Revises: 0003_fts_indexes
Create Date: 2026-12-15 00:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0004_review_events"
down_revision: Union[str, Sequence[str], None] = "0003_fts_indexes"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "review_events",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("review_id", sa.Integer(), nullable=False),
        sa.Column("insight_id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("actor_id", sa.Integer(), nullable=True),
        sa.Column("decision", sa.String(length=32), nullable=False),
        sa.Column("edited_summary", sa.Text(), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["insight_id"], ["insights.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["review_id"], ["reviews.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["actor_id"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_review_events_id", "review_events", ["id"])
    op.create_index("ix_review_events_review_id", "review_events", ["review_id"])
    op.create_index("ix_review_events_insight_id", "review_events", ["insight_id"])
    op.create_index("ix_review_events_user_id", "review_events", ["user_id"])
    op.create_index("ix_review_events_actor_id", "review_events", ["actor_id"])


def downgrade() -> None:
    op.drop_index("ix_review_events_actor_id", table_name="review_events")
    op.drop_index("ix_review_events_user_id", table_name="review_events")
    op.drop_index("ix_review_events_insight_id", table_name="review_events")
    op.drop_index("ix_review_events_review_id", table_name="review_events")
    op.drop_index("ix_review_events_id", table_name="review_events")
    op.drop_table("review_events")
