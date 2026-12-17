"""Welcome conversation state, versioned project profile, connectors, project-scoped memories.

Revision ID: 0011_profile_connectors_intake
Revises: 0010_projects_and_demo
Create Date: 2026-12-17 18:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0011_profile_connectors_intake"
down_revision: Union[str, Sequence[str], None] = "0010_projects_and_demo"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("projects", sa.Column("intake_state", sa.Text(), nullable=True))
    op.add_column("projects", sa.Column("intake_completed_at", sa.DateTime(timezone=True), nullable=True))

    op.create_table(
        "project_profiles",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("project_id", sa.Integer(), sa.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False),
        sa.Column("field", sa.String(length=40), nullable=False),
        sa.Column("value", sa.Text(), nullable=True),
        sa.Column("source", sa.String(length=16), nullable=False, server_default="said"),
        sa.Column("confidence", sa.Float(), nullable=False, server_default="1"),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_project_profiles_id", "project_profiles", ["id"])
    op.create_index("ix_project_profiles_project_id", "project_profiles", ["project_id"])
    op.create_index("ix_project_profiles_project_field", "project_profiles", ["project_id", "field"])

    op.create_table(
        "project_connectors",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("project_id", sa.Integer(), sa.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False),
        sa.Column("type", sa.String(length=32), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False, server_default="connected"),
        sa.Column("settings_json", sa.Text(), nullable=True),
        sa.Column("encrypted_credentials", sa.Text(), nullable=True),
        sa.Column("credential_hint", sa.String(length=16), nullable=True),
        sa.Column("scopes", sa.String(length=255), nullable=True),
        sa.Column("connected_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("project_id", "type", name="uq_project_connector_type"),
    )
    op.create_index("ix_project_connectors_id", "project_connectors", ["id"])
    op.create_index("ix_project_connectors_project_id", "project_connectors", ["project_id"])

    op.add_column("memories", sa.Column("project_id", sa.Integer(), nullable=True))
    op.create_foreign_key(
        "fk_memories_project_id", "memories", "projects", ["project_id"], ["id"], ondelete="CASCADE"
    )
    op.create_index("ix_memories_project_id", "memories", ["project_id"])


def downgrade() -> None:
    op.drop_index("ix_memories_project_id", table_name="memories")
    op.drop_constraint("fk_memories_project_id", "memories", type_="foreignkey")
    op.drop_column("memories", "project_id")
    op.drop_table("project_connectors")
    op.drop_table("project_profiles")
    op.drop_column("projects", "intake_completed_at")
    op.drop_column("projects", "intake_state")
