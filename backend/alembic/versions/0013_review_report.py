"""Review checkpoint and editable report on runs.

Revision ID: 0013_review_report
Revises: 0012_runs
Create Date: 2026-12-18 09:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0013_review_report"
down_revision: Union[str, Sequence[str], None] = "0012_runs"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("runs", sa.Column("report_md", sa.Text(), nullable=True))
    op.add_column("runs", sa.Column("report_edited", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.add_column("runs", sa.Column("report_stale", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.add_column("runs", sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("runs", sa.Column("report_approved_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("runs", sa.Column("report_exported_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    for col in ("report_exported_at", "report_approved_at", "reviewed_at", "report_stale", "report_edited", "report_md"):
        op.drop_column("runs", col)
