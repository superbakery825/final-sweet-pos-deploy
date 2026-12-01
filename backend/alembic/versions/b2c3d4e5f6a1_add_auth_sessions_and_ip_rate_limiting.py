"""add_auth_sessions_and_ip_rate_limiting

Revision ID: b2c3d4e5f6a1
Revises: a1b2c3d4e5f6
Create Date: 2026-11-16 14:40:00.000000

"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = 'b2c3d4e5f6a1'
down_revision: Union[str, None] = 'a1b2c3d4e5f6'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    conn = op.get_bind()

    # 1. Enhance auth_failed_logins with ip_address, attempt_type and compound indexes
    conn.execute(sa.text("""
        ALTER TABLE auth_failed_logins 
        ADD COLUMN IF NOT EXISTS ip_address VARCHAR(64) DEFAULT '127.0.0.1';
    """))
    conn.execute(sa.text("""
        ALTER TABLE auth_failed_logins 
        ADD COLUMN IF NOT EXISTS attempt_type VARCHAR(32) DEFAULT 'login';
    """))
    conn.execute(sa.text("""
        CREATE INDEX IF NOT EXISTS idx_failed_logins_ip ON auth_failed_logins(ip_address, timestamp);
    """))
    conn.execute(sa.text("""
        CREATE INDEX IF NOT EXISTS idx_failed_logins_ident_ip ON auth_failed_logins(identifier, ip_address, timestamp);
    """))

    # 2. Create auth_sessions registry table for server-side token invalidation and multi-session tracking
    conn.execute(sa.text("""
        CREATE TABLE IF NOT EXISTS auth_sessions (
            id SERIAL PRIMARY KEY,
            jti VARCHAR(64) NOT NULL UNIQUE,
            user_id INTEGER NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
            ip_address VARCHAR(64),
            user_agent VARCHAR(512),
            is_revoked BOOLEAN NOT NULL DEFAULT FALSE,
            created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
            expires_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
            revoked_at TIMESTAMP WITHOUT TIME ZONE,
            last_activity TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
    """))
    conn.execute(sa.text("""
        CREATE INDEX IF NOT EXISTS idx_auth_sessions_jti ON auth_sessions(jti);
    """))
    conn.execute(sa.text("""
        CREATE INDEX IF NOT EXISTS idx_auth_sessions_user ON auth_sessions(user_id, is_revoked);
    """))


def downgrade() -> None:
    conn = op.get_bind()
    conn.execute(sa.text("DROP TABLE IF EXISTS auth_sessions;"))
    conn.execute(sa.text("DROP INDEX IF EXISTS idx_failed_logins_ident_ip;"))
    conn.execute(sa.text("DROP INDEX IF EXISTS idx_failed_logins_ip;"))
    conn.execute(sa.text("ALTER TABLE auth_failed_logins DROP COLUMN IF EXISTS attempt_type;"))
    conn.execute(sa.text("ALTER TABLE auth_failed_logins DROP COLUMN IF EXISTS ip_address;"))
