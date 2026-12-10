"""add_items_pagination_indexes

Revision ID: d2e3f4a5b6c7
Revises: c1d2e3f4a5b6
Create Date: 2026-12-10 13:40:00.000000

"""
from typing import Sequence, Union
from alembic import op
from sqlalchemy import inspect, text


revision: str = "d2e3f4a5b6c7"
down_revision: Union[str, None] = "c1d2e3f4a5b6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    conn = op.get_bind()
    insp = inspect(conn)
    if not insp.has_table("items"):
        return

    # Composite index for default paginated query: WHERE is_active = true ORDER BY name, id
    conn.execute(text(
        "CREATE INDEX IF NOT EXISTS ix_items_is_active_name ON items (is_active, name, id)"
    ))

    # Trigram GIN indexes (if pg_trgm is available) for ILIKE '%...%' filtering on category_name & manufacturer_name
    has_trgm = conn.execute(
        text("SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm'")
    ).scalar()
    if has_trgm:
        conn.execute(text(
            "CREATE INDEX IF NOT EXISTS ix_items_category_name_trgm ON items USING gin (category_name gin_trgm_ops)"
        ))
        conn.execute(text(
            "CREATE INDEX IF NOT EXISTS ix_items_manufacturer_name_trgm ON items USING gin (manufacturer_name gin_trgm_ops)"
        ))
    else:
        conn.execute(text(
            "CREATE INDEX IF NOT EXISTS ix_items_category_name ON items (category_name)"
        ))
        conn.execute(text(
            "CREATE INDEX IF NOT EXISTS ix_items_manufacturer_name ON items (manufacturer_name)"
        ))

    # Drop redundant non-unique barcode index (items_barcode_key unique index already covers barcode)
    conn.execute(text("DROP INDEX IF EXISTS ix_items_barcode"))


def downgrade() -> None:
    conn = op.get_bind()
    conn.execute(text("DROP INDEX IF EXISTS ix_items_is_active_name"))
    conn.execute(text("DROP INDEX IF EXISTS ix_items_category_name_trgm"))
    conn.execute(text("DROP INDEX IF EXISTS ix_items_manufacturer_name_trgm"))
    conn.execute(text("DROP INDEX IF EXISTS ix_items_category_name"))
    conn.execute(text("DROP INDEX IF EXISTS ix_items_manufacturer_name"))
    conn.execute(text("CREATE INDEX IF NOT EXISTS ix_items_barcode ON items (barcode)"))
