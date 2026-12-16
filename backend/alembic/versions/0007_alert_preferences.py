"""Add alert preferences to users.

Revision ID: 0007_alert_preferences
Revises: 0006_price_observations
Create Date: 2026-12-15 01:02:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0007_alert_preferences"
down_revision: Union[str, Sequence[str], None] = "0006_price_observations"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("users", sa.Column("alert_webhook_url", sa.String(length=1024), nullable=True))
    op.add_column(
        "users",
        sa.Column("alert_digest_enabled", sa.Boolean(), nullable=False, server_default=sa.false()),
    )


def downgrade() -> None:
    op.drop_column("users", "alert_digest_enabled")
    op.drop_column("users", "alert_webhook_url")
