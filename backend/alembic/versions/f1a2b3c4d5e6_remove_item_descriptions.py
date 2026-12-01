"""remove_item_descriptions

Revision ID: f1a2b3c4d5e6
Revises: e5f6a1b2c3d4
Create Date: 2026-11-11 14:55:00.000000

"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = 'f1a2b3c4d5e6'
down_revision: Union[str, None] = 'e5f6a1b2c3d4'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    conn = op.get_bind()
    conn.execute(sa.text("ALTER TABLE items DROP COLUMN IF EXISTS description;"))
    conn.execute(sa.text("ALTER TABLE items DROP COLUMN IF EXISTS description_urdu;"))


def downgrade() -> None:
    conn = op.get_bind()
    conn.execute(sa.text("ALTER TABLE items ADD COLUMN IF NOT EXISTS description VARCHAR;"))
    conn.execute(sa.text("ALTER TABLE items ADD COLUMN IF NOT EXISTS description_urdu VARCHAR;"))
