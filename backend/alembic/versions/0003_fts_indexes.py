"""Add PostgreSQL full-text search GIN indexes.

Revision ID: 0003_fts_indexes
Revises: 0002_dead_letter_jobs
Create Date: 2026-12-14 14:00:00

"""
from typing import Sequence, Union

from alembic import op

revision: str = "0003_fts_indexes"
down_revision: Union[str, Sequence[str], None] = "0002_dead_letter_jobs"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute(
            "CREATE INDEX IF NOT EXISTS ix_insights_fts ON insights "
            "USING gin (to_tsvector('english', coalesce(summary, '') || ' ' || coalesce(evidence_quote, '') || ' ' || coalesce(category, '')))"
        )
        op.execute(
            "CREATE INDEX IF NOT EXISTS ix_snapshots_fts ON snapshots "
            "USING gin (to_tsvector('english', coalesce(content_text, '')))"
        )


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute("DROP INDEX IF EXISTS ix_snapshots_fts")
        op.execute("DROP INDEX IF EXISTS ix_insights_fts")
