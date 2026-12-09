"""
Granular Permission & Route Authorization Mapping
===================================================
Maps each API endpoint path and method to its required granular permission.
If an endpoint has a dedicated permission requirement, it verifies:
1. System 'admin' role bypasses all checks.
2. Direct user-assigned permission or role-assigned permission matches the required key.
3. Unauthenticated requests receive 401 Unauthorized.
4. Authenticated requests lacking the required permission receive 403 Forbidden.
"""

from typing import Optional, Dict, Tuple
from fastapi import Request, HTTPException, status, Depends
from sqlalchemy.orm import Session
from ..database import get_db
from ..models import AuthUser, AuthRole, AuthUserRole, AuthPermission, AuthRolePermission, AuthUserPermission
from ..api.auth import require_current_user

# Method + Path Pattern -> Required Permission Key
# Stricter admin-only endpoints are noted and verified separately.
ROUTE_PERMISSION_MAP: Dict[str, str] = {
    # Sales & Held Sales
    "GET:/api/sales": "sales",
    "POST:/api/sales": "sales",
    "GET:/api/last-sale-price": "sales",
    "GET:/api/held-sales": "sales",
    "POST:/api/held-sales": "sales",
    "DELETE:/api/held-sales": "sales",
    
    # Purchases & Held Purchases
    "GET:/api/purchases": "purchases",
    "POST:/api/purchases": "purchases",
    "GET:/api/held-purchases": "purchases",
    "POST:/api/held-purchases": "purchases",
    "DELETE:/api/held-purchases": "purchases",

    # Returns (read/create allowed by role perm; delete is admin-only)
    "GET:/api/sale-returns": "sales",
    "POST:/api/sale-returns": "sales",
    "DELETE:/api/sale-returns": "__ADMIN_ONLY__",
    "GET:/api/purchase-returns": "purchases",
    "POST:/api/purchase-returns": "purchases",
    "DELETE:/api/purchase-returns": "__ADMIN_ONLY__",

    # Inventory / Items / Categories / Manufacturers / Price Groups
    "GET:/api/items": "inventory",
    "POST:/api/items": "inventory",
    "PUT:/api/items": "inventory",
    "DELETE:/api/items": "__ADMIN_ONLY__",
    "GET:/api/categories": "inventory",
    "POST:/api/categories": "inventory",
    "PUT:/api/categories": "inventory",
    "GET:/api/manufacturers": "inventory",
    "POST:/api/manufacturers": "inventory",
    "PUT:/api/manufacturers": "inventory",
    "GET:/api/price-groups": "inventory",
    "POST:/api/price-groups": "inventory",
    "PUT:/api/price-groups": "inventory",

    # Customers
    "GET:/api/customers": "customers",
    "POST:/api/customers": "customers",
    "PUT:/api/customers": "customers",

    # Vendors
    "GET:/api/vendors": "vendors",
    "POST:/api/vendors": "vendors",
    "PUT:/api/vendors": "vendors",

    # Phone Book
    "GET:/api/phone-book": "phone-book",
    "POST:/api/phone-book": "phone-book",
    "PUT:/api/phone-book": "phone-book",

    # Employees & HR
    "GET:/api/employees": "employees",
    "POST:/api/employees": "employees",
    "PUT:/api/employees": "employees",
    "GET:/api/attendance": "employees",
    "POST:/api/attendance": "employees",
    "GET:/api/salaries": "employee-payment",
    "POST:/api/salaries": "employee-payment",

    # Banking & Financials
    "GET:/api/bank-accounts": "bank-accounts",
    "GET:/api/cash-balance": "cashbook",
    "GET:/api/cashbook": "cashbook",
    "GET:/api/finance/overview": "finance",
    "GET:/api/finance/transfers": "finance",
    "POST:/api/finance/transfers": "finance",
    "GET:/api/finance/statement": "finance",
    "POST:/api/finance/journal": "finance",
    "POST:/api/finance/payments": "finance",
    "PUT:/api/finance/payments": "finance",
    "PATCH:/api/finance/payments": "finance",
    "GET:/api/finance/payment-history": "finance",
    "GET:/api/day-closings": "cashbook",
    "POST:/api/day-closings": "__ADMIN_ONLY__",
    "PUT:/api/sales": "sales",
    "DELETE:/api/sales": "__ADMIN_ONLY__",
    "PUT:/api/purchases": "purchases",
    "DELETE:/api/purchases": "__ADMIN_ONLY__",
    "PUT:/api/expenses": "expenses",
    "DELETE:/api/expenses": "__ADMIN_ONLY__",
    "DELETE:/api/finance/payments": "__ADMIN_ONLY__",

    # Expenses
    "GET:/api/expenses": "expenses",
    "POST:/api/expenses": "expenses",

    # Settings
    "GET:/api/settings/company": "settings",

    # Notifications & Order Sheets & Reports
    "GET:/api/notifications": "notifications",
    "POST:/api/notifications": "notifications",
    "PATCH:/api/notifications": "notifications",
    "DELETE:/api/notifications": "notifications",
    "GET:/api/order-sheet": "purchases",
    "POST:/api/order-sheets": "purchases",
    "PUT:/api/order-sheets": "purchases",
    "DELETE:/api/order-sheets": "purchases",
    "GET:/api/reports": "reports",
}

def resolve_required_permission(method: str, path: str) -> Optional[str]:
    """
    Finds the required permission key for a given method and path.
    """
    # 1. Exact match
    key = f"{method}:{path}"
    if key in ROUTE_PERMISSION_MAP:
        return ROUTE_PERMISSION_MAP[key]

    # 2. Path prefix matching (longest prefix first with segment boundary)
    candidates = sorted(
        ((k.split(":", 1)[1], perm) for k, perm in ROUTE_PERMISSION_MAP.items() if k.split(":", 1)[0] == method),
        key=lambda item: len(item[0]),
        reverse=True,
    )
    for p, perm in candidates:
        if path == p or path.startswith(p + "/"):
            # Special check: /api/employees/{id}/salary-history requires employee-history
            if path.startswith("/api/employees/") and "/salary-history" in path:
                return "employee-history"
            if path.startswith("/api/employees/") and "/payroll-summary" in path:
                return "employees"
            if path.startswith("/api/employees/") and "/payments" in path:
                return "employee-payment"
            if path.startswith("/api/reports/cashbook"):
                return "cashbook"
            if path.startswith("/api/reports/day-closing"):
                return "cashbook"
            return perm

    # Fail-closed default: any unmapped /api/* route requires admin role
    return "__ADMIN_ONLY__"

def verify_user_has_permission(user: AuthUser, permission_key: str, db: Session) -> bool:
    """Checks whether user has admin role or the specific permission (fail-closed)."""
    if not permission_key:
        return False

    # 1. Administrators possess all permissions implicitly
    is_admin = db.query(AuthUserRole).join(AuthRole, AuthUserRole.role_id == AuthRole.id).filter(
        AuthUserRole.user_id == user.id,
        AuthRole.name == "admin"
    ).first()
    if is_admin:
        return True

    if permission_key == "__ADMIN_ONLY__":
        return False

    # 2. Check direct user-specific permissions
    has_perm = db.query(AuthUserPermission).join(AuthPermission, AuthUserPermission.permission_id == AuthPermission.id).filter(
        AuthUserPermission.user_id == user.id,
        AuthPermission.key == permission_key
    ).first()
    if has_perm:
        return True

    # 3. Check role-assigned permissions
    has_role_perm = db.query(AuthRolePermission).join(
        AuthUserRole, AuthRolePermission.role_id == AuthUserRole.role_id
    ).join(
        AuthPermission, AuthRolePermission.permission_id == AuthPermission.id
    ).filter(
        AuthUserRole.user_id == user.id,
        AuthPermission.key == permission_key
    ).first()
    if has_role_perm:
        return True

    return False
