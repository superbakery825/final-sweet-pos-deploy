"""commercial_readiness_schema_sync

Revision ID: b8c9d0e1f2a3
Revises: a1b2c3d4e5f7
Create Date: 2026-12-01 15:35:00.000000

"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect, text


revision: str = "b8c9d0e1f2a3"
down_revision: Union[str, None] = "a1b2c3d4e5f7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _has_table(conn, name: str) -> bool:
    return inspect(conn).has_table(name)


def _has_column(conn, table: str, col: str) -> bool:
    return any(c["name"] == col for c in inspect(conn).get_columns(table))


def _has_unique(conn, table: str, name: str) -> bool:
    return any(u["name"] == name for u in inspect(conn).get_unique_constraints(table))


def upgrade() -> None:
    conn = op.get_bind()

    # 1. Create 6 ORM tables previously missing from Alembic migrations (idempotent, exact ORM parity)
    if not _has_table(conn, "order_sheets"):
        op.create_table(
            "order_sheets",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("order_number", sa.String(), nullable=True),
            sa.Column("start_date", sa.String(), nullable=True),
            sa.Column("end_date", sa.String(), nullable=True),
            sa.Column("notes", sa.String(), nullable=True),
            sa.Column("total_items", sa.Integer(), server_default="0", nullable=False),
            sa.Column("total_quantity", sa.Numeric(15, 2), server_default="0", nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        )
        op.create_index("ix_order_sheets_order_number", "order_sheets", ["order_number"])
        op.create_index("ix_order_sheets_created_at", "order_sheets", ["created_at"])

    if not _has_table(conn, "order_sheet_items"):
        op.create_table(
            "order_sheet_items",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("order_sheet_id", sa.Integer(), sa.ForeignKey("order_sheets.id", ondelete="CASCADE"), nullable=False),
            sa.Column("item_id", sa.Integer(), sa.ForeignKey("items.id"), nullable=False),
            sa.Column("item_name", sa.String(), nullable=False),
            sa.Column("item_name_urdu", sa.String(), nullable=True),
            sa.Column("manufacturer_name", sa.String(), nullable=True),
            sa.Column("category_name", sa.String(), nullable=True),
            sa.Column("required_qty", sa.Numeric(15, 2), nullable=False),
            sa.Column("primary_unit", sa.String(), server_default="unit", nullable=True),
        )
        op.create_index("ix_order_sheet_items_order_sheet_id", "order_sheet_items", ["order_sheet_id"])
        op.create_index("ix_order_sheet_items_item_id", "order_sheet_items", ["item_id"])

    if not _has_table(conn, "employee_salary_history"):
        op.create_table(
            "employee_salary_history",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("employee_id", sa.Integer(), sa.ForeignKey("employees.id", ondelete="CASCADE"), nullable=False),
            sa.Column("salary", sa.Numeric(15, 2), nullable=False),
            sa.Column("effective_from", sa.Date(), nullable=False),
            sa.Column("effective_to", sa.Date(), nullable=True),
            sa.Column("notes", sa.String(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=True),
        )
        op.create_index("ix_employee_salary_history_employee_id", "employee_salary_history", ["employee_id"])
        op.create_index("ix_employee_salary_history_effective_from", "employee_salary_history", ["effective_from"])
        op.create_index("ix_employee_salary_history_effective_to", "employee_salary_history", ["effective_to"])

    if not _has_table(conn, "backup_history"):
        op.create_table(
            "backup_history",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("backup_id", sa.String(), nullable=False, unique=True),
            sa.Column("filename", sa.String(), nullable=False),
            sa.Column("backup_type", sa.String(), server_default="full", nullable=False),
            sa.Column("file_size", sa.Integer(), nullable=True),
            sa.Column("file_hash", sa.String(), nullable=True),
            sa.Column("storage_path", sa.String(), nullable=True),
            sa.Column("total_tables", sa.Integer(), server_default="0", nullable=False),
            sa.Column("total_records", sa.Integer(), server_default="0", nullable=False),
            sa.Column("status", sa.String(), server_default="completed", nullable=False),
            sa.Column("created_by", sa.Integer(), nullable=True),
            sa.Column("created_by_username", sa.String(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        )
        op.create_index("ix_backup_history_created_at", "backup_history", ["created_at"])

    if not _has_table(conn, "restoration_history"):
        op.create_table(
            "restoration_history",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("restoration_id", sa.String(), nullable=False, unique=True),
            sa.Column("filename", sa.String(), nullable=False),
            sa.Column("backup_type", sa.String(), server_default="full", nullable=False),
            sa.Column("backup_created_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("safety_backup_ref", sa.String(), nullable=True),
            sa.Column("restored_tables", sa.Integer(), server_default="0", nullable=False),
            sa.Column("restored_records", sa.Integer(), server_default="0", nullable=False),
            sa.Column("duration_seconds", sa.Float(), server_default="0", nullable=False),
            sa.Column("status", sa.String(), server_default="completed", nullable=False),
            sa.Column("verification_summary", sa.Text(), nullable=True),
            sa.Column("failure_reason", sa.Text(), nullable=True),
            sa.Column("initiated_by", sa.Integer(), nullable=True),
            sa.Column("initiated_by_username", sa.String(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        )
        op.create_index("ix_restoration_history_created_at", "restoration_history", ["created_at"])

    if not _has_table(conn, "maintenance_mode"):
        op.create_table(
            "maintenance_mode",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("is_active", sa.Boolean(), server_default=sa.text("false"), nullable=False),
            sa.Column("operation_id", sa.String(), nullable=True),
            sa.Column("message", sa.String(), server_default="Database restoration in progress", nullable=False),
            sa.Column("started_by", sa.String(), nullable=True),
            sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        )

    # 2. Create new commercial-readiness tables (idempotency, inventory ledger, shared rate limits)
    if not _has_table(conn, "idempotency_keys"):
        op.create_table(
            "idempotency_keys",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("key", sa.String(128), nullable=False),
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("auth_users.id", ondelete="CASCADE"), nullable=True),
            sa.Column("endpoint", sa.String(128), nullable=False),
            sa.Column("request_hash", sa.String(64), nullable=False),
            sa.Column("status_code", sa.Integer(), nullable=False),
            sa.Column("response_body", sa.Text(), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.UniqueConstraint("key", "user_id", "endpoint", name="uq_idempotency_key_user_ep"),
        )
        op.create_index("ix_idempotency_keys_key", "idempotency_keys", ["key"])
        op.create_index("ix_idempotency_keys_created_at", "idempotency_keys", ["created_at"])

    if not _has_table(conn, "inventory_movements"):
        op.create_table(
            "inventory_movements",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("item_id", sa.Integer(), sa.ForeignKey("items.id"), nullable=False),
            sa.Column("quantity_delta", sa.Numeric(15, 2), nullable=False),
            sa.Column("stock_before", sa.Numeric(15, 2), nullable=False),
            sa.Column("stock_after", sa.Numeric(15, 2), nullable=False),
            sa.Column("movement_type", sa.String(32), nullable=False),
            sa.Column("reference_type", sa.String(64), nullable=True),
            sa.Column("reference_id", sa.Integer(), nullable=True),
            sa.Column("created_by", sa.Integer(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.Column("notes", sa.String(512), nullable=True),
        )
        op.create_index("ix_inventory_movements_item_id", "inventory_movements", ["item_id"])
        op.create_index("ix_inv_mov_item_created", "inventory_movements", ["item_id", "created_at"])
        op.create_index("ix_inv_mov_ref", "inventory_movements", ["reference_type", "reference_id"])

    if not _has_table(conn, "shared_rate_limits"):
        op.create_table(
            "shared_rate_limits",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("bucket_key", sa.String(160), nullable=False),
            sa.Column("window_start", sa.Integer(), nullable=False),
            sa.Column("count", sa.Integer(), server_default="1", nullable=False),
            sa.UniqueConstraint("bucket_key", "window_start", name="uq_rate_limit_bucket_window"),
        )
        op.create_index("ix_shared_rate_limits_bucket_key", "shared_rate_limits", ["bucket_key"])
        op.create_index("ix_shared_rate_limits_window_start", "shared_rate_limits", ["window_start"])

    # 3. Seed price_groups 1-4 and synchronize price_groups_id_seq (fixes SCH-02)
    conn.execute(text("""
        INSERT INTO price_groups (id, name) VALUES
            (1, 'Sale Price 1'),
            (2, 'Sale Price 2'),
            (3, 'Sale Price 3'),
            (4, 'Sale Price 4')
        ON CONFLICT (id) DO NOTHING;
    """))
    conn.execute(text("""
        SELECT setval(
            pg_get_serial_sequence('price_groups', 'id'),
            GREATEST((SELECT COALESCE(MAX(id), 1) FROM price_groups), 4)
        );
    """))

    # 4. Atomic sequence for order_sheets (fixes CON-03)
    conn.execute(text("CREATE SEQUENCE IF NOT EXISTS order_sheet_seq START 1;"))
    conn.execute(text("""
        SELECT setval(
            'order_sheet_seq',
            GREATEST((SELECT COALESCE(MAX(id), 0) FROM order_sheets) + 1, 1),
            false
        );
    """))

    # 5. Add missing columns: sale_return_items.is_damaged & financial_transactions.entry_side
    if not _has_column(conn, "sale_return_items", "is_damaged"):
        op.add_column(
            "sale_return_items",
            sa.Column("is_damaged", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        )
    if not _has_column(conn, "financial_transactions", "entry_side"):
        op.add_column(
            "financial_transactions",
            sa.Column("entry_side", sa.String(16), nullable=True),
        )

    # 6. Upgrade NUMERIC(10, 2) / NUMERIC(12, 2) -> NUMERIC(15, 2) and TIMESTAMP -> TIMESTAMPTZ
    conn.execute(text("""
        DO $$
        DECLARE
            r RECORD;
        BEGIN
            FOR r IN
                SELECT table_name, column_name
                FROM information_schema.columns
                WHERE table_schema = 'public'
                  AND data_type = 'numeric'
                  AND numeric_precision IN (10, 12)
                  AND numeric_scale = 2
            LOOP
                EXECUTE format('ALTER TABLE %I ALTER COLUMN %I TYPE NUMERIC(15, 2)', r.table_name, r.column_name);
            END LOOP;

            FOR r IN
                SELECT table_name, column_name
                FROM information_schema.columns
                WHERE table_schema = 'public'
                  AND data_type = 'timestamp without time zone'
            LOOP
                EXECUTE format(
                    'ALTER TABLE %I ALTER COLUMN %I TYPE TIMESTAMPTZ USING %I AT TIME ZONE ''UTC''',
                    r.table_name, r.column_name, r.column_name
                );
            END LOOP;
        END $$;
    """))

    # 7. Unique constraint on attendance(employee_id, date) (fixes SCH-03)
    if not _has_unique(conn, "attendance", "uq_attendance_employee_date"):
        conn.execute(text("""
            DELETE FROM attendance a
            USING attendance b
            WHERE a.id < b.id AND a.employee_id = b.employee_id AND a.date = b.date;
        """))
        op.create_unique_constraint("uq_attendance_employee_date", "attendance", ["employee_id", "date"])

    # 8. Core CHECK constraints (preserving negative items.stock intentionally)
    check_ddls = [
        ("sale_items", "ck_sale_items_qty_pos", "quantity > 0"),
        ("sale_items", "ck_sale_items_price_nonneg", "rate >= 0"),
        ("purchase_items", "ck_purchase_items_qty_pos", "quantity > 0"),
        ("purchase_items", "ck_purchase_items_price_nonneg", "cost >= 0"),
        ("sale_return_items", "ck_sale_return_items_qty_pos", "quantity > 0"),
        ("purchase_return_items", "ck_purchase_return_items_qty_pos", "quantity > 0"),
        ("sales", "ck_sales_nonneg", "total_amount >= 0 AND discount >= 0 AND paid_amount >= 0 AND COALESCE(bank_paid, 0) >= 0"),
        ("purchases", "ck_purchases_nonneg", "total_amount >= 0 AND discount >= 0 AND paid_amount >= 0 AND COALESCE(bank_paid, 0) >= 0"),
        ("expenses", "ck_expenses_amount_pos", "amount > 0"),
        ("account_transfers", "ck_transfers_amount_pos", "amount > 0"),
        ("financial_transactions", "ck_ft_amount_nonneg", "amount >= 0"),
        ("items", "ck_items_prices_nonneg", "cost_price >= 0 AND COALESCE(sale_price_1, 0) >= 0"),
    ]
    for tbl, cname, expr in check_ddls:
        conn.execute(text(f"""
            DO $$
            BEGIN
                IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = '{cname}') THEN
                    ALTER TABLE {tbl} ADD CONSTRAINT {cname} CHECK ({expr}) NOT VALID;
                END IF;
            END $$;
        """))

    # 9. Drop exact duplicate ix_<table>_id indexes & prefix-redundant indexes (fixes PERF-06)
    conn.execute(text("""
        DO $$
        DECLARE
            r RECORD;
        BEGIN
            FOR r IN
                SELECT indexname
                FROM pg_indexes
                WHERE schemaname = 'public'
                  AND indexname = 'ix_' || tablename || '_id'
                  AND indexdef NOT LIKE '%PRIMARY KEY%'
            LOOP
                EXECUTE format('DROP INDEX IF EXISTS %I', r.indexname);
            END LOOP;
        END $$;
    """))
    for redundant_idx in ("ix_auth_user_roles_user_id", "ix_auth_role_permissions_role_id", "ix_auth_user_permissions_user_id"):
        conn.execute(text(f"DROP INDEX IF EXISTS {redundant_idx};"))

    # 10. Performance indexes: financial_transactions(reference_type, reference_id), pg_trgm & vendors (PERF-04, PERF-05)
    conn.execute(text("CREATE INDEX IF NOT EXISTS ix_ft_ref_type_id ON financial_transactions (reference_type, reference_id);"))
    conn.execute(text("CREATE INDEX IF NOT EXISTS ix_vendors_contact ON vendors (contact);"))
    conn.execute(text("CREATE INDEX IF NOT EXISTS ix_vendors_distributor ON vendors (distributor_name);"))
    conn.execute(text("CREATE INDEX IF NOT EXISTS ix_customers_phone ON customers (phone);"))
    conn.execute(text("CREATE INDEX IF NOT EXISTS ix_items_barcode ON items (barcode);"))
    try:
        conn.execute(text("CREATE EXTENSION IF NOT EXISTS pg_trgm;"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS ix_items_name_trgm ON items USING gin (name gin_trgm_ops);"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS ix_customers_name_trgm ON customers USING gin (name gin_trgm_ops);"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS ix_vendors_name_trgm ON vendors USING gin (name gin_trgm_ops);"))
    except Exception:
        pass


def downgrade() -> None:
    conn = op.get_bind()
    conn.execute(text("DROP INDEX IF EXISTS ix_ft_ref_type_id;"))
    conn.execute(text("DROP INDEX IF EXISTS ix_items_name_trgm;"))
    conn.execute(text("DROP INDEX IF EXISTS ix_customers_name_trgm;"))
    conn.execute(text("DROP INDEX IF EXISTS ix_vendors_name_trgm;"))
    if _has_unique(conn, "attendance", "uq_attendance_employee_date"):
        op.drop_constraint("uq_attendance_employee_date", "attendance", type_="unique")
    if _has_column(conn, "financial_transactions", "entry_side"):
        op.drop_column("financial_transactions", "entry_side")
    if _has_column(conn, "sale_return_items", "is_damaged"):
        op.drop_column("sale_return_items", "is_damaged")
    conn.execute(text("DROP SEQUENCE IF EXISTS order_sheet_seq;"))
    for tbl in ("shared_rate_limits", "inventory_movements", "idempotency_keys"):
        if _has_table(conn, tbl):
            op.drop_table(tbl)
