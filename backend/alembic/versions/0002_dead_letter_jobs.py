"""Add dead_letter_jobs table.

Revision ID: 0002_dead_letter_jobs
Revises: 0001_initial_schema
Create Date: 2026-12-14 12:50:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0002_dead_letter_jobs"
down_revision: Union[str, Sequence[str], None] = "0001_initial_schema"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "dead_letter_jobs",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=True),
        sa.Column("tracked_page_id", sa.Integer(), nullable=True),
        sa.Column("task_id", sa.String(length=128), nullable=False),
        sa.Column("task_name", sa.String(length=255), nullable=False),
        sa.Column("queue_name", sa.String(length=128), nullable=False, server_default="signaldesk.dlq"),
        sa.Column("error_message", sa.Text(), nullable=False),
        sa.Column("retries", sa.Integer(), nullable=False, server_default=sa.text("0")),
        sa.Column(
            "payload",
            sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql"),
            nullable=True,
        ),
        sa.Column("failed_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["tracked_page_id"], ["tracked_pages.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_dead_letter_jobs_id", "dead_letter_jobs", ["id"])
    op.create_index("ix_dead_letter_jobs_user_id", "dead_letter_jobs", ["user_id"])
    op.create_index("ix_dead_letter_jobs_tracked_page_id", "dead_letter_jobs", ["tracked_page_id"])
    op.create_index("ix_dead_letter_jobs_task_id", "dead_letter_jobs", ["task_id"])


def downgrade() -> None:
    op.drop_index("ix_dead_letter_jobs_task_id", table_name="dead_letter_jobs")
    op.drop_index("ix_dead_letter_jobs_tracked_page_id", table_name="dead_letter_jobs")
    op.drop_index("ix_dead_letter_jobs_user_id", table_name="dead_letter_jobs")
    op.drop_index("ix_dead_letter_jobs_id", table_name="dead_letter_jobs")
    op.drop_table("dead_letter_jobs")
