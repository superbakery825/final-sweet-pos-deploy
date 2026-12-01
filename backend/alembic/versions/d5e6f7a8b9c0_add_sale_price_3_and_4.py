"""add_sale_price_3_and_4

Revision ID: d5e6f7a8b9c0
Revises: c3d4e5f6a1b2
Create Date: 2026-11-16 16:00:00.000000

"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa


revision: str = 'd5e6f7a8b9c0'
down_revision: Union[str, None] = 'c3d4e5f6a1b2'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    conn = op.get_bind()

    # 1. Add sale_price_3 and sale_price_4 columns to items table safely
    conn.execute(sa.text("""
        ALTER TABLE items 
        ADD COLUMN IF NOT EXISTS sale_price_3 NUMERIC(10, 2) DEFAULT 0;
    """))
    conn.execute(sa.text("""
        ALTER TABLE items 
        ADD COLUMN IF NOT EXISTS sale_price_4 NUMERIC(10, 2) DEFAULT 0;
    """))

    # 2. Safely initialize any existing NULL values to 0 for consistency
    conn.execute(sa.text("""
        UPDATE items 
        SET sale_price_3 = 0 
        WHERE sale_price_3 IS NULL;
    """))
    conn.execute(sa.text("""
        UPDATE items 
        SET sale_price_4 = 0 
        WHERE sale_price_4 IS NULL;
    """))

    # 3. Ensure Price Groups 3 and 4 exist in price_groups table
    conn.execute(sa.text("""
        INSERT INTO price_groups (id, name)
        VALUES (3, 'Sale Price 3')
        ON CONFLICT (id) DO NOTHING;
    """))
    conn.execute(sa.text("""
        INSERT INTO price_groups (id, name)
        VALUES (4, 'Sale Price 4')
        ON CONFLICT (id) DO NOTHING;
    """))


def downgrade() -> None:
    conn = op.get_bind()
    conn.execute(sa.text("""
        ALTER TABLE items 
        DROP COLUMN IF EXISTS sale_price_4;
    """))
    conn.execute(sa.text("""
        ALTER TABLE items 
        DROP COLUMN IF EXISTS sale_price_3;
    """))
    conn.execute(sa.text("""
        DELETE FROM price_groups WHERE id IN (3, 4);
    """))
