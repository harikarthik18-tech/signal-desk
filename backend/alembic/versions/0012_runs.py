"""Automatic pipeline: runs, sources, findings, run chat messages, run events.

Revision ID: 0012_runs
Revises: 0011_profile_connectors_intake
Create Date: 2026-12-17 22:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0012_runs"
down_revision: Union[str, Sequence[str], None] = "0011_profile_connectors_intake"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _ts(name: str, nullable: bool = True) -> sa.Column:
    if nullable:
        return sa.Column(name, sa.DateTime(timezone=True), nullable=True)
    return sa.Column(name, sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False)


def upgrade() -> None:
    op.create_table(
        "runs",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("project_id", sa.Integer(), sa.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False, server_default="Analysis"),
        sa.Column("status", sa.String(length=16), nullable=False, server_default="queued"),
        sa.Column("pinned", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("plan_pause", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("plan_json", sa.Text(), nullable=True),
        sa.Column("stage_status_json", sa.Text(), nullable=True),
        sa.Column("sections_json", sa.Text(), nullable=True),
        sa.Column("critique_json", sa.Text(), nullable=True),
        sa.Column("timings_json", sa.Text(), nullable=True),
        sa.Column("summary_json", sa.Text(), nullable=True),
        sa.Column("tokens", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("calls", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("searches", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("fetches", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("error", sa.Text(), nullable=True),
        _ts("started_at"),
        _ts("finished_at"),
        _ts("deleted_at"),
        _ts("created_at", nullable=False),
        _ts("updated_at", nullable=False),
    )
    op.create_index("ix_runs_id", "runs", ["id"])
    op.create_index("ix_runs_project_id", "runs", ["project_id"])

    op.create_table(
        "run_sources",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("run_id", sa.Integer(), sa.ForeignKey("runs.id", ondelete="CASCADE"), nullable=False),
        sa.Column("ref", sa.Integer(), nullable=False),
        sa.Column("kind", sa.String(length=16), nullable=False, server_default="web"),
        sa.Column("url", sa.String(length=1024), nullable=False),
        sa.Column("title", sa.String(length=300), nullable=False, server_default=""),
        sa.Column("snippet", sa.Text(), nullable=True),
        sa.Column("text", sa.Text(), nullable=True),
        sa.Column("sections", sa.String(length=120), nullable=True),
        sa.Column("fetched", sa.Boolean(), nullable=False, server_default=sa.false()),
        _ts("created_at", nullable=False),
    )
    op.create_index("ix_run_sources_id", "run_sources", ["id"])
    op.create_index("ix_run_sources_run_id", "run_sources", ["run_id"])

    op.create_table(
        "findings",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("run_id", sa.Integer(), sa.ForeignKey("runs.id", ondelete="CASCADE"), nullable=False),
        sa.Column("section", sa.String(length=16), nullable=False),
        sa.Column("claim", sa.Text(), nullable=False),
        sa.Column("detail_json", sa.Text(), nullable=True),
        sa.Column("quote", sa.Text(), nullable=True),
        sa.Column("source_id", sa.Integer(), sa.ForeignKey("run_sources.id", ondelete="SET NULL"), nullable=True),
        sa.Column("confidence", sa.String(length=8), nullable=False, server_default="medium"),
        sa.Column("verified", sa.String(length=12), nullable=False, server_default="unverified"),
        sa.Column("decision", sa.String(length=12), nullable=False, server_default="pending"),
        sa.Column("edited_text", sa.Text(), nullable=True),
        sa.Column("decided_by", sa.Integer(), nullable=True),
        _ts("decided_at"),
        sa.Column("challenge_json", sa.Text(), nullable=True),
        _ts("created_at", nullable=False),
    )
    op.create_index("ix_findings_id", "findings", ["id"])
    op.create_index("ix_findings_run_id", "findings", ["run_id"])
    op.create_index("ix_findings_section", "findings", ["section"])

    op.create_table(
        "run_messages",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("run_id", sa.Integer(), sa.ForeignKey("runs.id", ondelete="CASCADE"), nullable=False),
        sa.Column("role", sa.String(length=16), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("meta", sa.Text(), nullable=True),
        _ts("created_at", nullable=False),
    )
    op.create_index("ix_run_messages_id", "run_messages", ["id"])
    op.create_index("ix_run_messages_run_id", "run_messages", ["run_id"])

    op.create_table(
        "run_events",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("run_id", sa.Integer(), sa.ForeignKey("runs.id", ondelete="CASCADE"), nullable=False),
        sa.Column("type", sa.String(length=32), nullable=False),
        sa.Column("payload", sa.Text(), nullable=True),
        _ts("created_at", nullable=False),
    )
    op.create_index("ix_run_events_id", "run_events", ["id"])
    op.create_index("ix_run_events_run_id", "run_events", ["run_id"])


def downgrade() -> None:
    op.drop_table("run_events")
    op.drop_table("run_messages")
    op.drop_table("findings")
    op.drop_table("run_sources")
    op.drop_table("runs")
