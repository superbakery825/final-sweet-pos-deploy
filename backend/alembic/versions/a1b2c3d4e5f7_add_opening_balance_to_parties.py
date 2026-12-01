"""add_opening_balance_to_parties

Revision ID: a1b2c3d4e5f7
Revises: f9a8b7c6d5e4
Create Date: 2026-12-01 09:00:00.000000

"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = 'a1b2c3d4e5f7'
down_revision: Union[str, None] = 'f9a8b7c6d5e4'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    conn = op.get_bind()
    conn.execute(sa.text("ALTER TABLE customers ADD COLUMN IF NOT EXISTS opening_balance NUMERIC(10, 2) DEFAULT 0 NOT NULL;"))
    conn.execute(sa.text("ALTER TABLE vendors ADD COLUMN IF NOT EXISTS opening_balance NUMERIC(10, 2) DEFAULT 0 NOT NULL;"))


def downgrade() -> None:
    conn = op.get_bind()
    conn.execute(sa.text("ALTER TABLE vendors DROP COLUMN IF EXISTS opening_balance;"))
    conn.execute(sa.text("ALTER TABLE customers DROP COLUMN IF EXISTS opening_balance;"))
