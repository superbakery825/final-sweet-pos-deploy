"""
SQLAlchemy ORM Database Models
===============================
Defines the relational database models and schema mappings for the POS application.
Each model corresponds directly to a PostgreSQL table and enforces column constraints,
default values, foreign keys, and bidirectional ORM relationships.

Architectural Domains:
----------------------
1. Authentication & Security (Users, Roles, Permissions, Failed Login Tracking)
2. Product Catalog & Inventory (Categories, Manufacturers, Price Groups, Items, Pricing)
3. CRM & Parties (Customers, Vendors, Phone Book)
4. Sales & Invoicing (Sales, Sale Items, Sale Returns, Held Sales)
5. Purchasing & Invoicing (Purchases, Purchase Items, Purchase Returns, Held Purchases)
6. Banking & Double-Entry Financials (Bank Accounts, Cashbook, Transfers, Transactions, Expenses, Day Closings)
7. Human Resources & Payroll (Employees, Salary History, Attendance, Salary Slips)
8. System Settings & Utilities (Company Settings, Reminders)
"""

from sqlalchemy import (
    Column,
    Integer,
    String,
    Numeric,
    Float,
    Boolean,
    DateTime,
    Date,
    ForeignKey,
    Text,
    UniqueConstraint,
    CheckConstraint,
    Index,
)
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from backend.database import Base


# =============================================================================
# 1. Product Catalog & Inventory Models
# =============================================================================

class Category(Base):
    """Product classification category (e.g., Biscuits, Cakes, Drinks)."""
    __tablename__ = "categories"

    id = Column(Integer, primary_key=True)
    name = Column(String, nullable=False)


class Manufacturer(Base):
    """Product brand or manufacturer entity."""
    __tablename__ = "manufacturers"

    id = Column(Integer, primary_key=True)
    name = Column(String, nullable=False)


class PriceGroup(Base):
    """Customer-specific pricing tier (e.g., Wholesale, Retail, VIP)."""
    __tablename__ = "price_groups"

    id = Column(Integer, primary_key=True)
    name = Column(String, nullable=False)


class Item(Base):
    """Master inventory item record with bilingual support, dual units, and stock levels."""
    __tablename__ = "items"

    id = Column(Integer, primary_key=True)
    name = Column(String, nullable=False)
    name_urdu = Column(String, index=True)
    category_id = Column(Integer, ForeignKey("categories.id"), index=True)
    manufacturer_id = Column(Integer, ForeignKey("manufacturers.id"), index=True)
    category_name = Column(String)
    manufacturer_name = Column(String)
    cost_price = Column(Numeric(15, 2), nullable=False)
    sale_price_1 = Column(Numeric(15, 2), default=0)
    sale_price_2 = Column(Numeric(15, 2), default=0)
    sale_price_3 = Column(Numeric(15, 2), default=0)
    sale_price_4 = Column(Numeric(15, 2), default=0)
    stock = Column(Numeric(15, 2), default=0, nullable=False)
    primary_unit = Column(String)
    secondary_unit = Column(String)
    primary_purchase_rate = Column(Numeric(15, 2), default=0)
    units_in_primary = Column(Integer, default=1)
    reorder_level = Column(Integer, default=0)
    expiry_date = Column(Date, index=True)
    barcode = Column(String, unique=True)
    is_active = Column(Boolean, default=True, server_default="true", nullable=False, index=True)

    # Relationships
    category = relationship("Category")
    manufacturer = relationship("Manufacturer")
    prices = relationship("ItemPrice", back_populates="item")


class ItemPrice(Base):
    """Item price override mapped to a specific PriceGroup."""
    __tablename__ = "item_prices"
    __table_args__ = (
        UniqueConstraint("item_id", "price_group_id", name="uq_item_price_group"),
    )

    id = Column(Integer, primary_key=True)
    item_id = Column(Integer, ForeignKey("items.id"), nullable=False, index=True)
    price_group_id = Column(Integer, ForeignKey("price_groups.id"), nullable=False, index=True)
    price = Column(Numeric(15, 2), nullable=False)

    # Relationships
    item = relationship("Item", back_populates="prices")
    price_group = relationship("PriceGroup")


# =============================================================================
# 2. CRM & Business Parties Models
# =============================================================================

class Customer(Base):
    """Customer account record tracking pending receivables, price tiers, and contact details."""
    __tablename__ = "customers"

    id = Column(Integer, primary_key=True)
    name = Column(String, nullable=False)
    phone = Column(String)
    address = Column(String)
    type = Column(String, default="customer", nullable=False)
    opening_balance = Column(Numeric(15, 2), default=0, server_default="0", nullable=False)
    pending_balance = Column(Numeric(15, 2), default=0, nullable=False)
    price_group_id = Column(Integer, ForeignKey("price_groups.id"), index=True)
    last_visit = Column(DateTime(timezone=True))
    is_active = Column(Boolean, default=True, server_default="true", nullable=False, index=True)

    # Relationships
    price_group = relationship("PriceGroup")


class Vendor(Base):
    """Supplier/Vendor record tracking pending payables and distributor details."""
    __tablename__ = "vendors"

    id = Column(Integer, primary_key=True)
    name = Column(String, nullable=False)
    contact = Column(String)
    address = Column(String)
    distributor_name = Column(String)
    opening_balance = Column(Numeric(15, 2), default=0, server_default="0", nullable=False)
    pending_balance = Column(Numeric(15, 2), default=0, nullable=False)
    last_visit = Column(DateTime(timezone=True))
    is_active = Column(Boolean, default=True, server_default="true", nullable=False, index=True)


class PhoneBookEntry(Base):
    """General contact directory for business partners, logistics, and emergency contacts."""
    __tablename__ = "phone_book_entries"

    id = Column(Integer, primary_key=True)
    name = Column(String, nullable=False)
    phone = Column(String, nullable=False)
    category = Column(String, default="Other", nullable=False)
    address = Column(String)
    city_name = Column(String)
    business_name = Column(String)
    notes = Column(String)
    created_at = Column(DateTime(timezone=True), default=func.now(), nullable=False, index=True)
    updated_at = Column(DateTime(timezone=True), default=func.now(), onupdate=func.now(), nullable=False)


# =============================================================================
# 3. Sales & Checkout Models
# =============================================================================

class Sale(Base):
    """Point of Sale sales invoice header record."""
    __tablename__ = "sales"

    id = Column(Integer, primary_key=True)
    customer_id = Column(Integer, ForeignKey("customers.id"), index=True)
    vendor_id = Column(Integer, ForeignKey("vendors.id"), index=True)
    date = Column(DateTime(timezone=True), default=func.now(), nullable=False, index=True)
    total_amount = Column(Numeric(15, 2), nullable=False)
    discount = Column(Numeric(15, 2), default=0, nullable=False, server_default="0")
    paid_amount = Column(Numeric(15, 2), default=0, nullable=False)
    bank_paid = Column(Numeric(15, 2), default=0, nullable=False, server_default="0")
    payment_method = Column(String, nullable=False)
    bank_account_id = Column(Integer, ForeignKey("bank_accounts.id"), index=True)

    # Relationships
    customer = relationship("Customer")
    vendor = relationship("Vendor")
    bank_account = relationship("BankAccount")
    items = relationship("SaleItem", back_populates="sale", cascade="all, delete-orphan")
    returns = relationship("SaleReturn", back_populates="sale")


class SaleItem(Base):
    """Line item on a sales invoice detailing quantity, rate, cost, and subtotal."""
    __tablename__ = "sale_items"

    id = Column(Integer, primary_key=True)
    sale_id = Column(Integer, ForeignKey("sales.id"), nullable=False, index=True)
    item_id = Column(Integer, ForeignKey("items.id"), nullable=False, index=True)
    quantity = Column(Numeric(15, 2), nullable=False)
    rate = Column(Numeric(15, 2), nullable=False)
    cost = Column(Numeric(15, 2), nullable=False)
    total = Column(Numeric(15, 2), nullable=False)

    # Relationships
    sale = relationship("Sale", back_populates="items")
    item = relationship("Item")


class SaleReturn(Base):
    """Customer sales return invoice header record."""
    __tablename__ = "sale_returns"

    id = Column(Integer, primary_key=True)
    sale_id = Column(Integer, ForeignKey("sales.id"), index=True)
    customer_id = Column(Integer, ForeignKey("customers.id"), index=True)
    vendor_id = Column(Integer, ForeignKey("vendors.id"), index=True)
    date = Column(DateTime(timezone=True), default=func.now(), nullable=False, index=True)
    total_amount = Column(Numeric(15, 2), nullable=False)
    cash_paid = Column(Numeric(15, 2), default=0, nullable=False, server_default="0")
    bank_paid = Column(Numeric(15, 2), default=0, nullable=False, server_default="0")
    refund_method = Column(String(50), default="credit")
    bank_account_id = Column(Integer, ForeignKey("bank_accounts.id"), index=True)
    notes = Column(String)

    # Relationships
    sale = relationship("Sale", back_populates="returns")
    customer = relationship("Customer")
    vendor = relationship("Vendor")
    bank_account = relationship("BankAccount")
    items = relationship("SaleReturnItem", back_populates="sale_return")


class SaleReturnItem(Base):
    """Line item on a sales return invoice restoring inventory stock."""
    __tablename__ = "sale_return_items"

    id = Column(Integer, primary_key=True)
    return_id = Column(Integer, ForeignKey("sale_returns.id"), nullable=False, index=True)
    item_id = Column(Integer, ForeignKey("items.id"), nullable=False, index=True)
    quantity = Column(Numeric(15, 2), nullable=False)
    rate = Column(Numeric(15, 2), nullable=False)
    total = Column(Numeric(15, 2), nullable=False)
    is_damaged = Column(Boolean, default=False, nullable=False, server_default="false")

    # Relationships
    sale_return = relationship("SaleReturn", back_populates="items")
    item = relationship("Item")


class HeldSale(Base):
    """Suspended/Parked sales cart awaiting completion or resumption."""
    __tablename__ = "held_sales"

    id = Column(Integer, primary_key=True)
    customer_id = Column(Integer, ForeignKey("customers.id"), index=True)
    vendor_id = Column(Integer, ForeignKey("vendors.id"), index=True)
    bank_account_id = Column(Integer, ForeignKey("bank_accounts.id"), index=True)
    payment_method = Column(String, default="cash", nullable=False)
    cash_paid = Column(Numeric(15, 2), default=0, nullable=False)
    bank_paid = Column(Numeric(15, 2), default=0, nullable=False)
    is_return_mode = Column(Boolean, default=False, nullable=False)
    return_notes = Column(String)
    cart_data = Column(String, nullable=False)
    total_amount = Column(Numeric(15, 2), default=0, nullable=False)
    discount = Column(Numeric(15, 2), default=0, nullable=False, server_default="0")
    created_at = Column(DateTime(timezone=True), default=func.now(), nullable=False, index=True)
    updated_at = Column(DateTime(timezone=True), default=func.now(), onupdate=func.now(), nullable=False)


# =============================================================================
# 4. Purchases & Invoicing Models
# =============================================================================

class Purchase(Base):
    """Vendor procurement invoice header record."""
    __tablename__ = "purchases"

    id = Column(Integer, primary_key=True)
    vendor_id = Column(Integer, ForeignKey("vendors.id"), index=True)
    customer_id = Column(Integer, ForeignKey("customers.id"), index=True)
    date = Column(DateTime(timezone=True), default=func.now(), nullable=False, index=True)
    total_amount = Column(Numeric(15, 2), nullable=False)
    discount = Column(Numeric(15, 2), default=0, nullable=False, server_default="0")
    paid_amount = Column(Numeric(15, 2), default=0, nullable=False)
    bank_paid = Column(Numeric(15, 2), default=0)
    payment_method = Column(String, default="cash", nullable=False, server_default="cash")
    bank_account_id = Column(Integer, ForeignKey("bank_accounts.id"), index=True)
    notes = Column(String)

    # Relationships
    vendor = relationship("Vendor")
    customer = relationship("Customer")
    bank_account = relationship("BankAccount")
    items = relationship("PurchaseItem", back_populates="purchase", cascade="all, delete-orphan")
    returns = relationship("PurchaseReturn", back_populates="purchase")


class PurchaseItem(Base):
    """Line item on a purchase invoice updating inventory stock and purchase costs."""
    __tablename__ = "purchase_items"

    id = Column(Integer, primary_key=True)
    purchase_id = Column(Integer, ForeignKey("purchases.id"), nullable=False, index=True)
    item_id = Column(Integer, ForeignKey("items.id"), nullable=False, index=True)
    quantity = Column(Numeric(15, 2), nullable=False)
    cost = Column(Numeric(15, 2), nullable=False)
    total = Column(Numeric(15, 2), nullable=False)
    reorder_level = Column(Integer)
    expiry_date = Column(Date, index=True)

    # Relationships
    purchase = relationship("Purchase", back_populates="items")
    item = relationship("Item")


class PurchaseReturn(Base):
    """Vendor purchase return invoice header record."""
    __tablename__ = "purchase_returns"

    id = Column(Integer, primary_key=True)
    purchase_id = Column(Integer, ForeignKey("purchases.id"), index=True)
    vendor_id = Column(Integer, ForeignKey("vendors.id"), index=True)
    customer_id = Column(Integer, ForeignKey("customers.id"), index=True)
    date = Column(DateTime(timezone=True), default=func.now(), nullable=False, index=True)
    total_amount = Column(Numeric(15, 2), nullable=False)
    cash_paid = Column(Numeric(15, 2), default=0, nullable=False, server_default="0")
    bank_paid = Column(Numeric(15, 2), default=0, nullable=False, server_default="0")
    refund_method = Column(String(50), default="credit")
    bank_account_id = Column(Integer, ForeignKey("bank_accounts.id"), index=True)
    notes = Column(String)

    # Relationships
    purchase = relationship("Purchase", back_populates="returns")
    vendor = relationship("Vendor")
    customer = relationship("Customer")
    bank_account = relationship("BankAccount")
    items = relationship("PurchaseReturnItem", back_populates="purchase_return")


class PurchaseReturnItem(Base):
    """Line item on a purchase return invoice reducing inventory stock."""
    __tablename__ = "purchase_return_items"

    id = Column(Integer, primary_key=True)
    return_id = Column(Integer, ForeignKey("purchase_returns.id"), nullable=False, index=True)
    item_id = Column(Integer, ForeignKey("items.id"), nullable=False, index=True)
    quantity = Column(Numeric(15, 2), nullable=False)
    cost = Column(Numeric(15, 2), nullable=False)
    total = Column(Numeric(15, 2), nullable=False)

    # Relationships
    purchase_return = relationship("PurchaseReturn", back_populates="items")
    item = relationship("Item")


class HeldPurchase(Base):
    """Suspended/Parked purchase cart awaiting completion or supplier verification."""
    __tablename__ = "held_purchases"

    id = Column(Integer, primary_key=True)
    vendor_id = Column(Integer, ForeignKey("vendors.id"), index=True)
    customer_id = Column(Integer, ForeignKey("customers.id"), index=True)
    bank_account_id = Column(Integer, ForeignKey("bank_accounts.id"), index=True)
    payment_method = Column(String, default="cash", nullable=False)
    cash_paid = Column(Numeric(15, 2), default=0, nullable=False)
    bank_paid = Column(Numeric(15, 2), default=0, nullable=False)
    purchase_date = Column(Date, nullable=False, index=True)
    purchase_notes = Column(String)
    is_return_mode = Column(Boolean, default=False, nullable=False)
    return_notes = Column(String)
    cart_data = Column(String, nullable=False)
    total_amount = Column(Numeric(15, 2), default=0, nullable=False)
    discount = Column(Numeric(15, 2), default=0, nullable=False, server_default="0")
    created_at = Column(DateTime(timezone=True), default=func.now(), nullable=False, index=True)
    updated_at = Column(DateTime(timezone=True), default=func.now(), onupdate=func.now(), nullable=False)


class OrderSheet(Base):
    """Saved Order Sheet record."""
    __tablename__ = "order_sheets"

    id = Column(Integer, primary_key=True)
    order_number = Column(String, index=True)
    start_date = Column(String, nullable=True)
    end_date = Column(String, nullable=True)
    notes = Column(String, nullable=True)
    total_items = Column(Integer, default=0, nullable=False)
    total_quantity = Column(Numeric(15, 2), default=0, nullable=False)
    created_at = Column(DateTime(timezone=True), default=func.now(), nullable=False, index=True)
    updated_at = Column(DateTime(timezone=True), default=func.now(), onupdate=func.now(), nullable=False)

    # Relationships
    items = relationship("OrderSheetItem", back_populates="order_sheet", cascade="all, delete-orphan")


class OrderSheetItem(Base):
    """Line item in a saved order sheet."""
    __tablename__ = "order_sheet_items"

    id = Column(Integer, primary_key=True)
    order_sheet_id = Column(Integer, ForeignKey("order_sheets.id", ondelete="CASCADE"), nullable=False, index=True)
    item_id = Column(Integer, ForeignKey("items.id"), nullable=False, index=True)
    item_name = Column(String, nullable=False)
    item_name_urdu = Column(String, nullable=True)
    manufacturer_name = Column(String, nullable=True)
    category_name = Column(String, nullable=True)
    required_qty = Column(Numeric(15, 2), nullable=False)
    primary_unit = Column(String, default="unit")

    # Relationships
    order_sheet = relationship("OrderSheet", back_populates="items")
    item = relationship("Item")


# =============================================================================
# 5. Banking & Double-Entry Financial Models
# =============================================================================

class BankAccount(Base):
    """Company bank account ledger record."""
    __tablename__ = "bank_accounts"

    id = Column(Integer, primary_key=True)
    bank_name = Column(String, nullable=False)
    account_number = Column(String, nullable=False)
    balance = Column(Numeric(15, 2), default=0, nullable=False)


class CashBalance(Base):
    """Cash on hand ledger single-row balance tracker."""
    __tablename__ = "cash_balance"

    id = Column(Integer, primary_key=True)
    balance = Column(Numeric(15, 2), default=0, nullable=False)


class AccountTransfer(Base):
    """Inter-account fund transfer (Cash to Bank, Bank to Cash, or Bank to Bank)."""
    __tablename__ = "account_transfers"

    id = Column(Integer, primary_key=True)
    date = Column(DateTime(timezone=True), default=func.now(), nullable=False, index=True)
    from_type = Column(String, nullable=False)
    from_bank_id = Column(Integer, ForeignKey("bank_accounts.id"), index=True)
    to_type = Column(String, nullable=False)
    to_bank_id = Column(Integer, ForeignKey("bank_accounts.id"), index=True)
    amount = Column(Numeric(15, 2), nullable=False)
    notes = Column(String)


class FinancialTransaction(Base):
    """Audit ledger entry for every debit and credit transaction."""
    __tablename__ = "financial_transactions"
    __table_args__ = (
        Index("ix_ft_ref_type_id", "reference_type", "reference_id"),
    )

    id = Column(Integer, primary_key=True)
    date = Column(DateTime(timezone=True), default=func.now(), nullable=False, index=True)
    account_type = Column(String, nullable=False)
    bank_account_id = Column(Integer, ForeignKey("bank_accounts.id"), index=True)
    transaction_type = Column(String, nullable=False)
    entry_side = Column(String(16), nullable=True)
    amount = Column(Numeric(15, 2), nullable=False)
    description = Column(String)
    notes = Column(String)
    reference_id = Column(Integer)
    reference_type = Column(String)
    customer_id = Column(Integer, ForeignKey("customers.id"), index=True)
    vendor_id = Column(Integer, ForeignKey("vendors.id"), index=True)


class Expense(Base):
    """Business operating expenditure record (Utilities, Rent, Supplies, Maintenance)."""
    __tablename__ = "expenses"

    id = Column(Integer, primary_key=True)
    date = Column(Date, nullable=False, index=True)
    category = Column(String, nullable=False)
    description = Column(String)
    amount = Column(Numeric(15, 2), nullable=False)
    payment_method = Column(String, default="cash", nullable=False)
    bank_account_id = Column(Integer, ForeignKey("bank_accounts.id"), index=True)
    notes = Column(String)
    created_at = Column(DateTime(timezone=True), default=func.now(), index=True)


class DayClosing(Base):
    """Daily register closing audit comparing recorded revenue with physical cash drawer count."""
    __tablename__ = "day_closings"

    id = Column(Integer, primary_key=True)
    business_date = Column(Date, unique=True, nullable=False)
    actual_cash = Column(Numeric(15, 2), nullable=False)
    variance = Column(Numeric(15, 2), nullable=False)
    notes = Column(String)
    closed_at = Column(DateTime(timezone=True), default=func.now(), nullable=False, index=True)
    closed_by = Column(Integer)
    closed_by_name = Column(String)
    created_at = Column(DateTime(timezone=True), default=func.now(), nullable=False, index=True)
    updated_at = Column(DateTime(timezone=True), default=func.now(), onupdate=func.now(), nullable=False)


# =============================================================================
# 6. Human Resources & Payroll Models
# =============================================================================

class Employee(Base):
    """Staff member profile tracking compensation, balance, and tenure."""
    __tablename__ = "employees"

    id = Column(Integer, primary_key=True)
    name = Column(String, nullable=False)
    designation = Column(String)
    phone = Column(String)
    cnic_number = Column(String)
    profile_photo = Column(String)
    address = Column(String)
    previous_balance = Column(Numeric(15, 2), default=0, nullable=False)
    salary = Column(Numeric(15, 2), default=0, nullable=False)
    joining_date = Column(Date, default=func.now())
    relieving_date = Column(Date)
    status = Column(String, default="active", nullable=False)

    # Relationships
    attendance = relationship("Attendance", back_populates="employee")
    salaries = relationship("Salary", back_populates="employee")
    salary_history = relationship(
        "EmployeeSalaryHistory",
        back_populates="employee",
        cascade="all, delete-orphan",
        order_by="EmployeeSalaryHistory.effective_from.asc()",
    )


class EmployeeSalaryHistory(Base):
    """Historical timeline of employee compensation revisions and raises."""
    __tablename__ = "employee_salary_history"

    id = Column(Integer, primary_key=True)
    employee_id = Column(Integer, ForeignKey("employees.id", ondelete="CASCADE"), nullable=False, index=True)
    salary = Column(Numeric(15, 2), nullable=False)
    effective_from = Column(Date, nullable=False, index=True)
    effective_to = Column(Date, nullable=True, index=True)
    notes = Column(String, nullable=True)
    created_at = Column(DateTime(timezone=True), default=func.now())

    # Relationships
    employee = relationship("Employee", back_populates="salary_history")


class Attendance(Base):
    """Daily employee attendance log (Present, Absent, Leave, Half-day)."""
    __tablename__ = "attendance"
    __table_args__ = (
        UniqueConstraint("employee_id", "date", name="uq_attendance_employee_date"),
    )

    id = Column(Integer, primary_key=True)
    employee_id = Column(Integer, ForeignKey("employees.id"), nullable=False, index=True)
    date = Column(Date, default=func.now(), nullable=False, index=True)
    status = Column(String, nullable=False)
    check_in = Column(String)
    check_out = Column(String)
    notes = Column(String)

    # Relationships
    employee = relationship("Employee", back_populates="attendance")


class Salary(Base):
    """Monthly employee salary disbursement voucher record."""
    __tablename__ = "salaries"

    id = Column(Integer, primary_key=True)
    employee_id = Column(Integer, ForeignKey("employees.id"), nullable=False, index=True)
    month = Column(String, nullable=False)
    amount = Column(Numeric(15, 2), nullable=False)
    payment_date = Column(DateTime(timezone=True), default=func.now(), nullable=False, index=True)
    payment_method = Column(String, nullable=False)
    bank_account_id = Column(Integer, ForeignKey("bank_accounts.id"), index=True)
    notes = Column(String)
    status = Column(String, default="paid", nullable=False)

    # Relationships
    employee = relationship("Employee", back_populates="salaries")


# =============================================================================
# 7. Authentication, RBAC & Security Models
# =============================================================================

class AuthUser(Base):
    """System user credentials and profile for application access."""
    __tablename__ = "auth_users"

    id = Column(Integer, primary_key=True)
    username = Column(String, unique=True, nullable=False)
    display_name = Column(String, nullable=False)
    password_hash = Column(String, nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), default=func.now(), nullable=False, index=True)
    updated_at = Column(DateTime(timezone=True), default=func.now(), onupdate=func.now(), nullable=False)


class AuthRole(Base):
    """Role definition grouping sets of permissions (e.g., Admin, Cashier, Manager)."""
    __tablename__ = "auth_roles"

    id = Column(Integer, primary_key=True)
    name = Column(String, unique=True, nullable=False)
    label = Column(String, nullable=False)
    is_system = Column(Boolean, default=False, nullable=False)


class AuthPermission(Base):
    """Granular action permission key."""
    __tablename__ = "auth_permissions"

    id = Column(Integer, primary_key=True)
    key = Column(String, unique=True, nullable=False)
    label = Column(String, nullable=False)


class AuthUserRole(Base):
    """Association table linking users to roles."""
    __tablename__ = "auth_user_roles"
    __table_args__ = (
        UniqueConstraint("user_id", "role_id", name="uq_user_role"),
    )

    user_id = Column(Integer, ForeignKey("auth_users.id", ondelete="CASCADE"), primary_key=True)
    role_id = Column(Integer, ForeignKey("auth_roles.id", ondelete="CASCADE"), primary_key=True)


class AuthRolePermission(Base):
    """Association table granting permissions to roles."""
    __tablename__ = "auth_role_permissions"

    role_id = Column(Integer, ForeignKey("auth_roles.id", ondelete="CASCADE"), primary_key=True)
    permission_id = Column(Integer, ForeignKey("auth_permissions.id", ondelete="CASCADE"), primary_key=True)


class AuthUserPermission(Base):
    """Direct per-user permission overrides and grants."""
    __tablename__ = "auth_user_permissions"
    __table_args__ = (
        UniqueConstraint("user_id", "permission_id", name="uq_user_permission"),
    )

    user_id = Column(Integer, ForeignKey("auth_users.id", ondelete="CASCADE"), primary_key=True)
    permission_id = Column(Integer, ForeignKey("auth_permissions.id", ondelete="CASCADE"), primary_key=True)


class AuthFailedLogin(Base):
    """Tracks failed login attempts for brute-force rate limiting and security lockout."""
    __tablename__ = "auth_failed_logins"

    id = Column(Integer, primary_key=True)
    identifier = Column(String, index=True, nullable=False)
    ip_address = Column(String(64), default="127.0.0.1", index=True)
    attempt_type = Column(String(32), default="login")
    timestamp = Column(Numeric(18, 4), nullable=False, index=True)


class AuthSession(Base):
    """Server-side active session registry for token revocation, JTI validation, and multi-session control."""
    __tablename__ = "auth_sessions"

    id = Column(Integer, primary_key=True)
    jti = Column(String(64), unique=True, nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("auth_users.id", ondelete="CASCADE"), nullable=False, index=True)
    ip_address = Column(String(64))
    user_agent = Column(String(512))
    is_revoked = Column(Boolean, default=False, nullable=False, index=True)
    created_at = Column(DateTime(timezone=True), default=func.now(), nullable=False)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    absolute_expires_at = Column(DateTime(timezone=True), nullable=False, index=True)
    revoked_at = Column(DateTime(timezone=True))
    last_activity = Column(DateTime(timezone=True), default=func.now(), onupdate=func.now(), nullable=False)
    last_activity_at = Column(DateTime(timezone=True), default=func.now(), nullable=False, index=True)

    user = relationship("AuthUser")


# =============================================================================
# 8. System Settings & Utilities Models
# =============================================================================

class CompanySetting(Base):
    """Global enterprise settings (Store branding, thermal receipt styling, SMS)."""
    __tablename__ = "company_settings"

    id = Column(Integer, primary_key=True)
    company_name = Column(String, default="My Company", nullable=False)
    logo = Column(String)
    address = Column(String)
    phone_1 = Column(String)
    phone_2 = Column(String)
    printer_type = Column(String, default="a4", nullable=False)
    receipt_row_height = Column(Integer, default=28, nullable=False)
    receipt_item_name_width = Column(Integer, default=39, nullable=False)
    receipt_quantity_width = Column(Integer, default=16, nullable=False)
    receipt_price_width = Column(Integer, default=15, nullable=False)
    receipt_total_width = Column(Integer, default=20, nullable=False)
    receipt_header_font_size = Column(Integer, default=19, nullable=False)
    receipt_body_font_size = Column(Integer, default=10, nullable=False)
    receipt_footer_font_size = Column(Integer, default=10, nullable=False)
    receipt_footer_note = Column(String, default="Thanks for shopping with us! Visit again.", nullable=False)
    receipt_sms_enabled = Column(Boolean, default=False, nullable=False)
    receipt_sms_template = Column(String, default="Thanks for shopping with us! Visit again. — {companyName}", nullable=False)
    receipt_printable_width_mm = Column(Float, default=72.0, nullable=False)
    receipt_horizontal_offset_mm = Column(Float, default=0.0, nullable=False)
    receipt_top_padding_mm = Column(Float, default=0.0, nullable=False)


class Reminder(Base):
    """Scheduled task and notification reminders for store administrators."""
    __tablename__ = "reminders"

    id = Column(Integer, primary_key=True)
    title = Column(String, nullable=False)
    description = Column(String)
    remind_at = Column(DateTime(timezone=True), nullable=False, index=True)
    priority = Column(String, default="normal", nullable=False)
    is_completed = Column(Boolean, default=False, nullable=False)
    created_by = Column(Integer)
    created_by_name = Column(String)
    created_at = Column(DateTime(timezone=True), default=func.now(), nullable=False, index=True)
    updated_at = Column(DateTime(timezone=True), default=func.now(), onupdate=func.now(), nullable=False)


# =============================================================================
# BACKUP & RESTORATION AUDIT & MAINTENANCE MODELS
# =============================================================================

class BackupHistory(Base):
    """Permanent audit log of generated full and custom database archives."""
    __tablename__ = "backup_history"

    id = Column(Integer, primary_key=True)
    backup_id = Column(String, unique=True, index=True, nullable=False)
    filename = Column(String, nullable=False)
    backup_type = Column(String, default="full", nullable=False) # 'full' | 'custom' | 'safety'
    file_size = Column(Integer, nullable=True) # size in bytes
    file_hash = Column(String, nullable=True) # SHA-256 hash
    storage_path = Column(String, nullable=True) # local filesystem path if retained
    total_tables = Column(Integer, default=0, nullable=False)
    total_records = Column(Integer, default=0, nullable=False)
    status = Column(String, default="completed", nullable=False) # 'completed' | 'failed'
    created_by = Column(Integer, nullable=True)
    created_by_username = Column(String, nullable=True)
    created_at = Column(DateTime(timezone=True), default=func.now(), nullable=False, index=True)


class RestorationHistory(Base):
    """Permanent audit log of all database restoration operations and integrity checks."""
    __tablename__ = "restoration_history"

    id = Column(Integer, primary_key=True)
    restoration_id = Column(String, unique=True, index=True, nullable=False)
    filename = Column(String, nullable=False)
    backup_type = Column(String, default="full", nullable=False)
    backup_created_at = Column(DateTime(timezone=True), nullable=True)
    safety_backup_ref = Column(String, nullable=True)
    restored_tables = Column(Integer, default=0, nullable=False)
    restored_records = Column(Integer, default=0, nullable=False)
    duration_seconds = Column(Float, default=0.0, nullable=False)
    status = Column(String, default="completed", nullable=False) # 'completed' | 'failed' | 'rolled_back'
    verification_summary = Column(Text, nullable=True) # JSON summary of integrity checks
    failure_reason = Column(Text, nullable=True)
    initiated_by = Column(Integer, nullable=True)
    initiated_by_username = Column(String, nullable=True)
    created_at = Column(DateTime(timezone=True), default=func.now(), nullable=False, index=True)


class MaintenanceMode(Base):
    """Cross-worker database state locking for maintenance operations like restore."""
    __tablename__ = "maintenance_mode"

    id = Column(Integer, primary_key=True)
    is_active = Column(Boolean, default=False, nullable=False)
    operation_id = Column(String, nullable=True)
    message = Column(String, default="Database restoration in progress", nullable=False)
    started_by = Column(String, nullable=True)
    started_at = Column(DateTime(timezone=True), nullable=True)
    updated_at = Column(DateTime(timezone=True), default=func.now(), onupdate=func.now(), nullable=False)


# =============================================================================
# SENSITIVE DELETION & CANCELLATION AUDIT TRAIL MODEL
# =============================================================================

class AuditLog(Base):
    """
    Permanent, tamper-evident audit record for master-record deletions,
    deactivations, and financial cancellations.
    Maintains historical accountability without cascading loss on user deletion.
    """
    __tablename__ = "audit_logs"

    id = Column(Integer, primary_key=True)
    operation_type = Column(String(32), nullable=False, index=True) # DELETE, DEACTIVATE, CANCEL, REVERSE
    record_type = Column(String(64), nullable=False, index=True)    # customer, vendor, item, sale, etc.
    record_id = Column(Integer, nullable=False, index=True)
    user_id = Column(Integer, nullable=True, index=True)            # Safe historical ref without cascade delete
    username = Column(String(128), nullable=True)
    timestamp = Column(DateTime(timezone=True), default=func.now(), nullable=False, index=True)
    financial_impact = Column(Numeric(15, 2), nullable=True)
    previous_values = Column(Text, nullable=True)                   # Sanitized JSON snapshot
    outcome = Column(String(32), default="SUCCESS", nullable=False) # SUCCESS, REJECTED, FAILED
    reason = Column(String(512), nullable=True)
    client_ip = Column(String(64), nullable=True)


# =============================================================================
# IDEMPOTENCY, INVENTORY AUDIT & SHARED RATE LIMITING MODELS
# =============================================================================

class IdempotencyKey(Base):
    """Stores idempotency keys for state-changing financial requests."""
    __tablename__ = "idempotency_keys"
    __table_args__ = (
        UniqueConstraint("key", "user_id", "endpoint", name="uq_idempotency_key_user_ep"),
    )

    id = Column(Integer, primary_key=True)
    key = Column(String(128), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("auth_users.id", ondelete="CASCADE"), nullable=True)
    endpoint = Column(String(128), nullable=False)
    request_hash = Column(String(64), nullable=False)
    status_code = Column(Integer, nullable=False)
    response_body = Column(Text, nullable=False)
    created_at = Column(DateTime(timezone=True), default=func.now(), nullable=False, index=True)


class InventoryMovement(Base):
    """Immutable inventory ledger tracking every stock change."""
    __tablename__ = "inventory_movements"
    __table_args__ = (
        Index("ix_inv_mov_item_created", "item_id", "created_at"),
        Index("ix_inv_mov_ref", "reference_type", "reference_id"),
    )

    id = Column(Integer, primary_key=True)
    item_id = Column(Integer, ForeignKey("items.id"), nullable=False, index=True)
    quantity_delta = Column(Numeric(15, 2), nullable=False)
    stock_before = Column(Numeric(15, 2), nullable=False)
    stock_after = Column(Numeric(15, 2), nullable=False)
    movement_type = Column(String(32), nullable=False)
    reference_type = Column(String(64), nullable=True)
    reference_id = Column(Integer, nullable=True)
    created_by = Column(Integer, nullable=True)
    created_at = Column(DateTime(timezone=True), default=func.now(), nullable=False)
    notes = Column(String(512), nullable=True)


class SharedRateLimit(Base):
    """PostgreSQL-backed sliding/fixed window rate limit counters shared across workers."""
    __tablename__ = "shared_rate_limits"
    __table_args__ = (
        UniqueConstraint("bucket_key", "window_start", name="uq_rate_limit_bucket_window"),
    )

    id = Column(Integer, primary_key=True)
    bucket_key = Column(String(160), nullable=False, index=True)
    window_start = Column(Integer, nullable=False, index=True)
    count = Column(Integer, default=1, nullable=False)



