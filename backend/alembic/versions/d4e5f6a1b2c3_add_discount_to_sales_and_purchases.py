"""add_discount_to_sales_and_purchases

Revision ID: d4e5f6a1b2c3
Revises: c1f4e8b23456
Create Date: 2026-11-05 18:18:00.000000

"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = 'd4e5f6a1b2c3'
down_revision: Union[str, None] = 'c1f4e8b23456'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    conn = op.get_bind()
    conn.execute(sa.text("ALTER TABLE sales ADD COLUMN IF NOT EXISTS discount NUMERIC(10, 2) DEFAULT 0 NOT NULL;"))
    conn.execute(sa.text("ALTER TABLE purchases ADD COLUMN IF NOT EXISTS discount NUMERIC(10, 2) DEFAULT 0 NOT NULL;"))
    conn.execute(sa.text("ALTER TABLE held_sales ADD COLUMN IF NOT EXISTS discount NUMERIC(10, 2) DEFAULT 0 NOT NULL;"))
    conn.execute(sa.text("ALTER TABLE held_purchases ADD COLUMN IF NOT EXISTS discount NUMERIC(10, 2) DEFAULT 0 NOT NULL;"))


def downgrade() -> None:
    op.drop_column('held_purchases', 'discount')
    op.drop_column('held_sales', 'discount')
    op.drop_column('purchases', 'discount')
    op.drop_column('sales', 'discount')
