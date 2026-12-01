"""add_audit_logs_table

Revision ID: e6f7a8b9c0d1
Revises: d5e6f7a8b9c0
Create Date: 2026-11-26 02:27:00.000000

"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa


revision: str = 'e6f7a8b9c0d1'
down_revision: Union[str, None] = 'd5e6f7a8b9c0'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    conn = op.get_bind()

    # Create audit_logs table safely
    conn.execute(sa.text("""
        CREATE TABLE IF NOT EXISTS audit_logs (
            id SERIAL PRIMARY KEY,
            operation_type VARCHAR(32) NOT NULL,
            record_type VARCHAR(64) NOT NULL,
            record_id INTEGER NOT NULL,
            user_id INTEGER NULL,
            username VARCHAR(128) NULL,
            timestamp TIMESTAMP WITHOUT TIME ZONE DEFAULT NOW() NOT NULL,
            financial_impact NUMERIC(12, 2) NULL,
            previous_values TEXT NULL,
            outcome VARCHAR(32) DEFAULT 'SUCCESS' NOT NULL,
            reason VARCHAR(512) NULL,
            client_ip VARCHAR(64) NULL
        );
        CREATE INDEX IF NOT EXISTS ix_audit_logs_id ON audit_logs (id);
        CREATE INDEX IF NOT EXISTS ix_audit_logs_op_type ON audit_logs (operation_type);
        CREATE INDEX IF NOT EXISTS ix_audit_logs_rec_type ON audit_logs (record_type);
        CREATE INDEX IF NOT EXISTS ix_audit_logs_rec_id ON audit_logs (record_id);
        CREATE INDEX IF NOT EXISTS ix_audit_logs_user_id ON audit_logs (user_id);
        CREATE INDEX IF NOT EXISTS ix_audit_logs_timestamp ON audit_logs (timestamp);
    """))


def downgrade() -> None:
    conn = op.get_bind()
    conn.execute(sa.text("DROP TABLE IF EXISTS audit_logs;"))
