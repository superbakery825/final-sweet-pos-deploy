"""add_performance_indexes

Revision ID: c1d2e3f4a5b6
Revises: b8c9d0e1f2a3
Create Date: 2026-12-07 15:50:00.000000

"""
from typing import Sequence, Union
from alembic import op
from sqlalchemy import inspect, text


revision: str = "c1d2e3f4a5b6"
down_revision: Union[str, None] = "b8c9d0e1f2a3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


INDEXES = [
    ("ix_fin_tx_account_type", "financial_transactions", "account_type"),
    ("ix_fin_tx_transaction_type", "financial_transactions", "transaction_type"),
    ("ix_fin_tx_date_type_acct", "financial_transactions", "date, transaction_type, account_type"),
    ("ix_expenses_category", "expenses", "category"),
    ("ix_vendors_name", "vendors", "name"),
    ("ix_vendors_contact", "vendors", "contact"),
    ("ix_employees_status", "employees", "status"),
    ("ix_attendance_status", "attendance", "status"),
    ("ix_salaries_status", "salaries", "status"),
]


def upgrade() -> None:
    conn = op.get_bind()
    insp = inspect(conn)
    for idx_name, table_name, cols in INDEXES:
        if insp.has_table(table_name):
            conn.execute(text(f"CREATE INDEX IF NOT EXISTS {idx_name} ON {table_name} ({cols})"))


def downgrade() -> None:
    conn = op.get_bind()
    for idx_name, _, _ in reversed(INDEXES):
        conn.execute(text(f"DROP INDEX IF EXISTS {idx_name}"))
