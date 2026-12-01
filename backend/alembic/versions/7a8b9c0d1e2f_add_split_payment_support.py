"""add_split_payment_support

Revision ID: 7a8b9c0d1e2f
Revises: f1a2b3c4d5e6
Create Date: 2026-11-11 16:40:00.000000

"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = '7a8b9c0d1e2f'
down_revision: Union[str, None] = 'f1a2b3c4d5e6'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    conn = op.get_bind()

    # 1. Add bank_paid to sales table
    conn.execute(sa.text("ALTER TABLE sales ADD COLUMN IF NOT EXISTS bank_paid NUMERIC(10, 2) DEFAULT 0 NOT NULL;"))

    # Backfill bank_paid for existing bank sales
    conn.execute(sa.text("UPDATE sales SET bank_paid = paid_amount WHERE payment_method = 'bank' AND (bank_paid IS NULL OR bank_paid = 0);"))

    # 2. Add payment_method to purchases table
    conn.execute(sa.text("ALTER TABLE purchases ADD COLUMN IF NOT EXISTS payment_method VARCHAR DEFAULT 'cash' NOT NULL;"))

    # Backfill payment_method for existing purchases
    conn.execute(sa.text("""
        UPDATE purchases
        SET payment_method = CASE
            WHEN bank_paid > 0 AND bank_paid >= paid_amount THEN 'bank'
            WHEN bank_paid > 0 AND bank_paid < paid_amount THEN 'split'
            ELSE 'cash'
        END
        WHERE payment_method = 'cash';
    """))


def downgrade() -> None:
    conn = op.get_bind()
    conn.execute(sa.text("ALTER TABLE sales DROP COLUMN IF EXISTS bank_paid;"))
    conn.execute(sa.text("ALTER TABLE purchases DROP COLUMN IF EXISTS payment_method;"))
