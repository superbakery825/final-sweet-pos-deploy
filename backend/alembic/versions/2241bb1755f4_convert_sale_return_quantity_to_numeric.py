"""convert_sale_return_quantity_to_numeric

Revision ID: 2241bb1755f4
Revises: a701c379b4e2
Create Date: 2026-11-04 18:11:12.367719

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '2241bb1755f4'
down_revision: Union[str, None] = 'a701c379b4e2'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.alter_column(
        'sale_return_items',
        'quantity',
        type_=sa.Numeric(precision=10, scale=2),
        postgresql_using='quantity::numeric(10,2)',
        existing_type=sa.INTEGER(),
        existing_nullable=False,
        nullable=False
    )
    op.alter_column(
        'purchase_return_items',
        'quantity',
        type_=sa.Numeric(precision=10, scale=2),
        postgresql_using='quantity::numeric(10,2)',
        existing_type=sa.INTEGER(),
        existing_nullable=False,
        nullable=False
    )


def downgrade() -> None:
    op.alter_column(
        'sale_return_items',
        'quantity',
        type_=sa.INTEGER(),
        postgresql_using='quantity::integer',
        existing_type=sa.Numeric(precision=10, scale=2),
        existing_nullable=False,
        nullable=False
    )
    op.alter_column(
        'purchase_return_items',
        'quantity',
        type_=sa.INTEGER(),
        postgresql_using='quantity::integer',
        existing_type=sa.Numeric(precision=10, scale=2),
        existing_nullable=False,
        nullable=False
    )
