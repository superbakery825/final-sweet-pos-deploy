"""add_session_lifecycle_absolute_expiration

Revision ID: c3d4e5f6a1b2
Revises: b2c3d4e5f6a1
Create Date: 2026-11-16 15:00:00.000000

"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = 'c3d4e5f6a1b2'
down_revision: Union[str, None] = 'b2c3d4e5f6a1'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    conn = op.get_bind()

    # Add absolute_expires_at and last_activity_at to auth_sessions
    conn.execute(sa.text("""
        ALTER TABLE auth_sessions 
        ADD COLUMN IF NOT EXISTS absolute_expires_at TIMESTAMP WITHOUT TIME ZONE;
    """))
    conn.execute(sa.text("""
        ALTER TABLE auth_sessions 
        ADD COLUMN IF NOT EXISTS last_activity_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP;
    """))
    # Backfill absolute_expires_at for any legacy active sessions (created_at + 12 hours)
    conn.execute(sa.text("""
        UPDATE auth_sessions 
        SET absolute_expires_at = created_at + INTERVAL '12 hours'
        WHERE absolute_expires_at IS NULL;
    """))
    conn.execute(sa.text("""
        UPDATE auth_sessions 
        SET last_activity_at = last_activity
        WHERE last_activity_at IS NULL;
    """))
    conn.execute(sa.text("""
        CREATE INDEX IF NOT EXISTS idx_auth_sessions_absolute_exp ON auth_sessions(absolute_expires_at);
    """))
    conn.execute(sa.text("""
        CREATE INDEX IF NOT EXISTS idx_auth_sessions_last_activity ON auth_sessions(last_activity_at);
    """))


def downgrade() -> None:
    conn = op.get_bind()
    conn.execute(sa.text("DROP INDEX IF EXISTS idx_auth_sessions_last_activity;"))
    conn.execute(sa.text("DROP INDEX IF EXISTS idx_auth_sessions_absolute_exp;"))
    conn.execute(sa.text("ALTER TABLE auth_sessions DROP COLUMN IF EXISTS last_activity_at;"))
    conn.execute(sa.text("ALTER TABLE auth_sessions DROP COLUMN IF EXISTS absolute_expires_at;"))
