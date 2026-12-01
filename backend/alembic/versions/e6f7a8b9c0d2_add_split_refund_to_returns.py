"""add_split_refund_to_returns

Revision ID: e6f7a8b9c0d2
Revises: d5e6f7a8b9c0
Create Date: 2026-11-30 19:30:00.000000

"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = 'e6f7a8b9c0d2'
down_revision: Union[str, None] = 'd5e6f7a8b9c0'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

def upgrade() -> None:
    conn = op.get_bind()
    conn.execute(sa.text("ALTER TABLE sale_returns ADD COLUMN IF NOT EXISTS cash_paid NUMERIC(10, 2) DEFAULT 0 NOT NULL;"))
    conn.execute(sa.text("ALTER TABLE sale_returns ADD COLUMN IF NOT EXISTS bank_paid NUMERIC(10, 2) DEFAULT 0 NOT NULL;"))
    conn.execute(sa.text("ALTER TABLE purchase_returns ADD COLUMN IF NOT EXISTS cash_paid NUMERIC(10, 2) DEFAULT 0 NOT NULL;"))
    conn.execute(sa.text("ALTER TABLE purchase_returns ADD COLUMN IF NOT EXISTS bank_paid NUMERIC(10, 2) DEFAULT 0 NOT NULL;"))

def downgrade() -> None:
    conn = op.get_bind()
    conn.execute(sa.text("ALTER TABLE sale_returns DROP COLUMN IF EXISTS cash_paid;"))
    conn.execute(sa.text("ALTER TABLE sale_returns DROP COLUMN IF EXISTS bank_paid;"))
    conn.execute(sa.text("ALTER TABLE purchase_returns DROP COLUMN IF EXISTS cash_paid;"))
    conn.execute(sa.text("ALTER TABLE purchase_returns DROP COLUMN IF EXISTS bank_paid;"))
