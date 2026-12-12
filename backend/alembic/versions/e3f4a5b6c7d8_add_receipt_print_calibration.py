"""add_receipt_print_calibration

Revision ID: e3f4a5b6c7d8
Revises: d2e3f4a5b6c7
Create Date: 2026-12-12 13:15:00.000000

"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect


revision: str = "e3f4a5b6c7d8"
down_revision: Union[str, None] = "d2e3f4a5b6c7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    conn = op.get_bind()
    insp = inspect(conn)
    if not insp.has_table("company_settings"):
        return

    existing_cols = {col["name"] for col in insp.get_columns("company_settings")}

    if "receipt_printable_width_mm" not in existing_cols:
        op.add_column(
            "company_settings",
            sa.Column("receipt_printable_width_mm", sa.Float(), nullable=False, server_default="72.0"),
        )
    if "receipt_horizontal_offset_mm" not in existing_cols:
        op.add_column(
            "company_settings",
            sa.Column("receipt_horizontal_offset_mm", sa.Float(), nullable=False, server_default="0.0"),
        )
    if "receipt_top_padding_mm" not in existing_cols:
        op.add_column(
            "company_settings",
            sa.Column("receipt_top_padding_mm", sa.Float(), nullable=False, server_default="0.0"),
        )


def downgrade() -> None:
    conn = op.get_bind()
    insp = inspect(conn)
    if not insp.has_table("company_settings"):
        return

    existing_cols = {col["name"] for col in insp.get_columns("company_settings")}

    if "receipt_top_padding_mm" in existing_cols:
        op.drop_column("company_settings", "receipt_top_padding_mm")
    if "receipt_horizontal_offset_mm" in existing_cols:
        op.drop_column("company_settings", "receipt_horizontal_offset_mm")
    if "receipt_printable_width_mm" in existing_cols:
        op.drop_column("company_settings", "receipt_printable_width_mm")
