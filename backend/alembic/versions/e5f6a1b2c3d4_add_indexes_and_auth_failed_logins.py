"""add_indexes_and_auth_failed_logins

Revision ID: e5f6a1b2c3d4
Revises: d4e5f6a1b2c3
Create Date: 2026-11-05 19:37:00.000000

"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = 'e5f6a1b2c3d4'
down_revision: Union[str, None] = 'd4e5f6a1b2c3'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    conn = op.get_bind()
    # High-frequency search performance B-tree indexes
    conn.execute(sa.text("CREATE INDEX IF NOT EXISTS ix_items_name ON items (name);"))
    conn.execute(sa.text("CREATE INDEX IF NOT EXISTS ix_customers_name ON customers (name);"))
    conn.execute(sa.text("CREATE INDEX IF NOT EXISTS ix_customers_phone ON customers (phone);"))

    # Persistent rate limiter table & indexes
    conn.execute(sa.text("""
        CREATE TABLE IF NOT EXISTS auth_failed_logins (
            id SERIAL PRIMARY KEY,
            identifier VARCHAR NOT NULL,
            timestamp DOUBLE PRECISION NOT NULL
        );
    """))
    conn.execute(sa.text("CREATE INDEX IF NOT EXISTS ix_auth_failed_logins_identifier ON auth_failed_logins (identifier);"))
    conn.execute(sa.text("CREATE INDEX IF NOT EXISTS ix_auth_failed_logins_timestamp ON auth_failed_logins (timestamp);"))


def downgrade() -> None:
    conn = op.get_bind()
    conn.execute(sa.text("DROP INDEX IF EXISTS ix_items_name;"))
    conn.execute(sa.text("DROP INDEX IF EXISTS ix_customers_name;"))
    conn.execute(sa.text("DROP INDEX IF EXISTS ix_customers_phone;"))
    conn.execute(sa.text("DROP TABLE IF EXISTS auth_failed_logins CASCADE;"))
