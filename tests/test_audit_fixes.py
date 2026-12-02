from datetime import date
from decimal import Decimal
from types import SimpleNamespace

from backend.api.auth import get_client_ip
from backend.api.people import get_daily_rate_for_date
from backend.schemas import SaleReturnItemBase, PurchaseReturnItemBase
from backend.security.permissions import resolve_required_permission


def test_rbac_prefix_boundary_and_duplicate_delete():
    # Segment boundary: /api/items should NOT match /api/items-admin
    perm_items = resolve_required_permission("GET", "/api/items")
    assert perm_items is not None and perm_items != "__ADMIN_ONLY__"
    assert resolve_required_permission("GET", "/api/items/123") == perm_items
    assert resolve_required_permission("GET", "/api/items-admin") == "__ADMIN_ONLY__"
    # DELETE:/api/finance/payments must be admin-only
    assert resolve_required_permission("DELETE", "/api/finance/payments/42") == "__ADMIN_ONLY__"


def test_x_forwarded_for_right_to_left_parsing():
    # Trusted proxy 127.0.0.1 appends true client IP 203.0.113.5 after attacker-spoofed 1.2.3.4
    req = SimpleNamespace(
        client=SimpleNamespace(host="127.0.0.1"),
        headers={"X-Forwarded-For": "1.2.3.4, 203.0.113.5"},
    )
    assert get_client_ip(req) == "203.0.113.5"


def test_payroll_daily_rate_uses_decimal():
    rate = get_daily_rate_for_date(date(2026, 1, 15), [], Decimal("30000.00"))
    assert isinstance(rate, Decimal)
    assert rate == Decimal("1000.00")


def test_return_item_schemas_accept_decimal_quantities():
    s = SaleReturnItemBase(
        return_id=1, item_id=2, quantity=Decimal("0.50"), rate=Decimal("100.00"), total=Decimal("50.00")
    )
    p = PurchaseReturnItemBase(
        return_id=1, item_id=2, quantity=Decimal("1.25"), cost=Decimal("80.00"), total=Decimal("100.00")
    )
    assert s.quantity == Decimal("0.50")
    assert p.quantity == Decimal("1.25")
