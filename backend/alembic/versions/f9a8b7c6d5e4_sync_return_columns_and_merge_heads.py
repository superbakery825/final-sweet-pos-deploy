"""sync_return_columns_and_merge_heads

Revision ID: f9a8b7c6d5e4
Revises: e6f7a8b9c0d1, e6f7a8b9c0d2
Create Date: 2026-11-30 23:42:00.000000

"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = 'f9a8b7c6d5e4'
down_revision: Union[str, Sequence[str], None] = ('e6f7a8b9c0d1', 'e6f7a8b9c0d2')
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    conn = op.get_bind()
    conn.execute(sa.text("ALTER TABLE sale_returns ADD COLUMN IF NOT EXISTS vendor_id INTEGER REFERENCES vendors(id);"))
    conn.execute(sa.text("ALTER TABLE sale_returns ADD COLUMN IF NOT EXISTS refund_method VARCHAR(50) DEFAULT 'credit';"))
    conn.execute(sa.text("ALTER TABLE sale_returns ADD COLUMN IF NOT EXISTS bank_account_id INTEGER REFERENCES bank_accounts(id);"))

    conn.execute(sa.text("ALTER TABLE purchase_returns ADD COLUMN IF NOT EXISTS refund_method VARCHAR(50) DEFAULT 'credit';"))
    conn.execute(sa.text("ALTER TABLE purchase_returns ADD COLUMN IF NOT EXISTS bank_account_id INTEGER REFERENCES bank_accounts(id);"))


def downgrade() -> None:
    conn = op.get_bind()
    conn.execute(sa.text("ALTER TABLE purchase_returns DROP COLUMN IF EXISTS bank_account_id;"))
    conn.execute(sa.text("ALTER TABLE purchase_returns DROP COLUMN IF EXISTS refund_method;"))
    conn.execute(sa.text("ALTER TABLE sale_returns DROP COLUMN IF EXISTS bank_account_id;"))
    conn.execute(sa.text("ALTER TABLE sale_returns DROP COLUMN IF EXISTS refund_method;"))
    conn.execute(sa.text("ALTER TABLE sale_returns DROP COLUMN IF EXISTS vendor_id;"))
