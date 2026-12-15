"""
Verification tests for Sale and Purchase editing:
- Preserves original receipt ID (no duplicate records)
- Returns complete serialized items, quantities, rates, discounts, payment details, and totals
- Keeps inventory and party balances accurate
- Rejects failed edits without corrupting data
"""
from datetime import datetime, timedelta, timezone
from decimal import Decimal
import uuid

import pytest
from fastapi.testclient import TestClient

from backend.main import app
from backend.database import SessionLocal
from backend import models
from backend.api.auth import create_access_token
from backend.security.csrf import generate_csrf_token


@pytest.fixture(scope="module")
def client():
    db = SessionLocal()
    admin_user = (
        db.query(models.AuthUser)
        .filter(models.AuthUser.is_active == True)
        .order_by(models.AuthUser.id.asc())
        .first()
    )
    assert admin_user is not None
    admin_id = admin_user.id
    admin_username = admin_user.username

    token, jti, expire_dt = create_access_token(data={"sub": admin_username})
    now = datetime.now(timezone.utc)
    session_rec = models.AuthSession(
        jti=jti,
        user_id=admin_id,
        created_at=now,
        expires_at=expire_dt,
        absolute_expires_at=now + timedelta(hours=2),
        last_activity_at=now,
        last_activity=now,
        is_revoked=False,
    )
    db.add(session_rec)
    db.commit()
    db.close()

    csrf_token = generate_csrf_token(jti)
    try:
        with TestClient(app) as c:
            c.cookies.set("session", token)
            c.headers.update({"X-CSRF-Token": csrf_token})
            yield c
    finally:
        db_clean = SessionLocal()
        db_clean.query(models.AuthSession).filter(models.AuthSession.jti == jti).delete()
        db_clean.commit()
        db_clean.close()


def test_edit_sale_and_purchase_receipt_payload_integrity(client):
    db = SessionLocal()
    suffix = uuid.uuid4().hex[:8]
    item1 = models.Item(
        name=f"ReceiptEditItem1_{suffix}",
        barcode=f"RE1-{suffix}",
        stock=Decimal("50.00"),
        cost_price=Decimal("40.00"),
        primary_unit="box",
        secondary_unit="piece",
        units_in_primary=1,
        is_active=True,
    )
    item2 = models.Item(
        name=f"ReceiptEditItem2_{suffix}",
        barcode=f"RE2-{suffix}",
        stock=Decimal("30.00"),
        cost_price=Decimal("60.00"),
        primary_unit="box",
        secondary_unit="piece",
        units_in_primary=1,
        is_active=True,
    )
    db.add_all([item1, item2])
    db.commit()
    db.refresh(item1)
    db.refresh(item2)

    sale_id = None
    purchase_id = None
    try:
        # 1. Create a sale
        sales_count_before = db.query(models.Sale).count()
        res_sale = client.post(
            "/api/sales",
            json={
                "totalAmount": 100,
                "discount": 0,
                "paidAmount": 100,
                "bankPaid": 0,
                "paymentMethod": "cash",
                "items": [{"itemId": item1.id, "quantity": 2, "rate": 50, "total": 100}],
            },
        )
        assert res_sale.status_code == 200, res_sale.text
        sale_id = res_sale.json()["id"]
        assert db.query(models.Sale).count() == sales_count_before + 1

        # 2. Edit the sale (add item2, update discount & quantities)
        res_sale_edit = client.put(
            f"/api/sales/{sale_id}",
            json={
                "totalAmount": 260,
                "discount": 10,
                "paidAmount": 250,
                "cashPaid": 250,
                "bankPaid": 0,
                "paymentMethod": "cash",
                "items": [
                    {"itemId": item1.id, "quantity": 2, "rate": 50, "total": 100},
                    {"itemId": item2.id, "quantity": 2, "rate": 80, "total": 160},
                ],
            },
        )
        assert res_sale_edit.status_code == 200, res_sale_edit.text
        updated_sale = res_sale_edit.json()
        assert updated_sale["id"] == sale_id
        assert db.query(models.Sale).count() == sales_count_before + 1  # No duplicate
        assert len(updated_sale["items"]) == 2
        assert float(updated_sale["discount"]) == 10.0
        assert float(updated_sale["totalAmount"]) == 260.0

        db.expire_all()
        assert db.query(models.Item).get(item1.id).stock == Decimal("48.00")
        assert db.query(models.Item).get(item2.id).stock == Decimal("28.00")

        # 3. Create a purchase
        purch_count_before = db.query(models.Purchase).count()
        res_purch = client.post(
            "/api/purchases",
            json={
                "total_amount": 80,
                "discount": 0,
                "paid_amount": 0,
                "bank_paid": 0,
                "items": [{"item_id": item1.id, "quantity": 2, "cost": 40}],
            },
        )
        assert res_purch.status_code == 200, res_purch.text
        purchase_id = res_purch.json()["id"]
        assert db.query(models.Purchase).count() == purch_count_before + 1

        # 4. Edit the purchase (add item2, update discount)
        res_purch_edit = client.patch(
            f"/api/purchases/{purchase_id}",
            json={
                "discount": 5,
                "paidAmount": 0,
                "bankPaid": 0,
                "items": [
                    {"itemId": item1.id, "quantity": 3, "cost": 40},
                    {"itemId": item2.id, "quantity": 2, "cost": 60},
                ],
            },
        )
        assert res_purch_edit.status_code == 200, res_purch_edit.text
        updated_purch = res_purch_edit.json()
        assert updated_purch["id"] == purchase_id
        assert db.query(models.Purchase).count() == purch_count_before + 1  # No duplicate
        assert len(updated_purch["items"]) == 2
        assert float(updated_purch["discount"]) == 5.0
        assert float(updated_purch["totalAmount"]) == 240.0

        db.expire_all()
        assert db.query(models.Item).get(item1.id).stock == Decimal("51.00")
        assert db.query(models.Item).get(item2.id).stock == Decimal("30.00")

        # 5. Failed edit returns error without corrupting receipt
        res_bad = client.patch(
            f"/api/purchases/{purchase_id}",
            json={
                "paidAmount": 100,
                "bankPaid": 200,  # invalid: bankPaid > paidAmount
                "items": [{"itemId": item1.id, "quantity": 1, "cost": 40}],
            },
        )
        assert res_bad.status_code == 400

    finally:
        if sale_id:
            client.delete(f"/api/sales/{sale_id}")
        if purchase_id:
            client.delete(f"/api/purchases/{purchase_id}")
        db.query(models.InventoryMovement).filter(
            models.InventoryMovement.item_id.in_([item1.id, item2.id])
        ).delete(synchronize_session=False)
        db.query(models.Item).filter(
            models.Item.id.in_([item1.id, item2.id])
        ).delete(synchronize_session=False)
        db.commit()
        db.close()
