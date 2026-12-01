"""add_urdu_support_to_items

Revision ID: c1f4e8b23456
Revises: 2241bb1755f4
Create Date: 2026-11-05 17:15:00.000000

"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = 'c1f4e8b23456'
down_revision: Union[str, None] = '2241bb1755f4'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    conn = op.get_bind()
    conn.execute(sa.text("ALTER TABLE items ADD COLUMN IF NOT EXISTS name_urdu VARCHAR;"))
    conn.execute(sa.text("ALTER TABLE items ADD COLUMN IF NOT EXISTS description VARCHAR;"))
    conn.execute(sa.text("ALTER TABLE items ADD COLUMN IF NOT EXISTS description_urdu VARCHAR;"))
    conn.execute(sa.text("CREATE INDEX IF NOT EXISTS ix_items_name_urdu ON items (name_urdu);"))


def downgrade() -> None:
    op.drop_index('ix_items_name_urdu', table_name='items')
    op.drop_column('items', 'description_urdu')
    op.drop_column('items', 'description')
    op.drop_column('items', 'name_urdu')
