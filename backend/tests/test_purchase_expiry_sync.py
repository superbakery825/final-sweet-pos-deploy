"""
Comprehensive verification tests for Purchase Entry -> Item Expiry Date sync
and Expiry Notifications against PostgreSQL.
"""
from datetime import date, datetime, timedelta, timezone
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
    assert admin_user is not None, "An active user is required in the database for integration tests"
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


def _create_test_item(db, name_prefix: str, expiry_date=None):
    suffix = uuid.uuid4().hex[:8]
    item = models.Item(
        name=f"{name_prefix}_{suffix}",
        barcode=f"TEST-{suffix}",
        stock=Decimal("10.00"),
        cost_price=Decimal("50.00"),
        primary_unit="box",
        secondary_unit="piece",
        units_in_primary=1,
        expiry_date=expiry_date,
        is_active=True,
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    return item


def _cleanup_test_records(db, item_ids, purchase_ids):
    if purchase_ids:
        db.query(models.FinancialTransaction).filter(
            models.FinancialTransaction.reference_type == "purchase",
            models.FinancialTransaction.reference_id.in_(purchase_ids),
        ).delete(synchronize_session=False)
        db.query(models.InventoryMovement).filter(
            models.InventoryMovement.reference_type == "purchase",
            models.InventoryMovement.reference_id.in_(purchase_ids),
        ).delete(synchronize_session=False)
        db.query(models.PurchaseItem).filter(
            models.PurchaseItem.purchase_id.in_(purchase_ids)
        ).delete(synchronize_session=False)
        db.query(models.Purchase).filter(
            models.Purchase.id.in_(purchase_ids)
        ).delete(synchronize_session=False)
    if item_ids:
        db.query(models.InventoryMovement).filter(
            models.InventoryMovement.item_id.in_(item_ids)
        ).delete(synchronize_session=False)
        db.query(models.PurchaseItem).filter(
            models.PurchaseItem.item_id.in_(item_ids)
        ).delete(synchronize_session=False)
        db.query(models.Item).filter(
            models.Item.id.in_(item_ids)
        ).delete(synchronize_session=False)
    db.commit()


def test_purchase_expiry_lifecycle_and_notifications(client):
    today = date.today()
    expired_date = today - timedelta(days=5)
    near_expiry_date = today + timedelta(days=10)
    far_future_date = today + timedelta(days=180)
    newer_future_date = today + timedelta(days=365)

    db = SessionLocal()
    created_item_ids = []
    created_purchase_ids = []

    try:
        # Setup 3 test items
        item_a = _create_test_item(db, "ExpiryTestA", expiry_date=expired_date)
        item_b = _create_test_item(db, "ExpiryTestB", expiry_date=near_expiry_date)
        item_c = _create_test_item(db, "ExpiryTestC", expiry_date=None)
        created_item_ids.extend([item_a.id, item_b.id, item_c.id])

        # Verify initial expiry alerts contain item_a (expired) and item_b (near-expiry), not item_c
        alerts_res = client.get("/api/notifications/expiry-alerts")
        assert alerts_res.status_code == 200
        alerts_by_id = {a["itemId"]: a for a in alerts_res.json()}
        assert item_a.id in alerts_by_id and alerts_by_id[item_a.id]["isExpired"] is True
        assert item_b.id in alerts_by_id and alerts_by_id[item_b.id]["isExpired"] is False
        assert item_c.id not in alerts_by_id

        # ------------------------------------------------------------------
        # Scenario 1, 2, 3, 4: Single purchase with 3 products:
        # - item_a: existing expired date replaced with far_future_date
        # - item_b: existing near-expiry date cleared (null)
        # - item_c: no expiry date receives near_expiry_date
        # ------------------------------------------------------------------
        p1_date = (datetime.now() - timedelta(days=2)).isoformat()
        res_p1 = client.post(
            "/api/purchases",
            json={
                "total_amount": 300,
                "paid_amount": 0,
                "date": p1_date,
                "items": [
                    {"item_id": item_a.id, "quantity": 2, "cost": 50, "expiry_date": far_future_date.isoformat()},
                    {"item_id": item_b.id, "quantity": 2, "cost": 50, "expiry_date": None},
                    {"item_id": item_c.id, "quantity": 2, "cost": 50, "expiry_date": near_expiry_date.isoformat()},
                ],
            },
        )
        assert res_p1.status_code == 200, res_p1.text
        p1_id = res_p1.json()["id"]
        created_purchase_ids.append(p1_id)

        # Verify persistence via fresh DB session (simulating app restart)
        db_fresh = SessionLocal()
        try:
            a_db = db_fresh.query(models.Item).get(item_a.id)
            b_db = db_fresh.query(models.Item).get(item_b.id)
            c_db = db_fresh.query(models.Item).get(item_c.id)
            assert a_db.expiry_date == far_future_date
            assert b_db.expiry_date is None
            assert c_db.expiry_date == near_expiry_date
        finally:
            db_fresh.close()

        # Verify notifications updated: item_a and item_b removed, item_c added, no duplicates
        alerts_res = client.get("/api/notifications/expiry-alerts")
        assert alerts_res.status_code == 200
        alerts = alerts_res.json()
        alert_item_ids = [a["itemId"] for a in alerts]
        assert len(alert_item_ids) == len(set(alert_item_ids)), "Duplicate expiry alerts found"
        assert item_a.id not in alert_item_ids
        assert item_b.id not in alert_item_ids
        assert item_c.id in alert_item_ids

        # ------------------------------------------------------------------
        # Scenario 5: Second (newer) purchase for item_a and item_c
        # - item_a gets newer_future_date
        # - item_c gets expired_date (to test expired notification)
        # ------------------------------------------------------------------
        p2_date = (datetime.now() - timedelta(days=1)).isoformat()
        res_p2 = client.post(
            "/api/purchases",
            json={
                "total_amount": 200,
                "paid_amount": 0,
                "date": p2_date,
                "items": [
                    {"item_id": item_a.id, "quantity": 2, "cost": 50, "expiry_date": newer_future_date.isoformat()},
                    {"item_id": item_c.id, "quantity": 2, "cost": 50, "expiry_date": expired_date.isoformat()},
                ],
            },
        )
        assert res_p2.status_code == 200, res_p2.text
        p2_id = res_p2.json()["id"]
        created_purchase_ids.append(p2_id)

        db.expire_all()
        assert db.query(models.Item).get(item_a.id).expiry_date == newer_future_date
        assert db.query(models.Item).get(item_c.id).expiry_date == expired_date

        # Verify item_c alert is now marked expired
        alerts_by_id = {a["itemId"]: a for a in client.get("/api/notifications/expiry-alerts").json()}
        assert item_c.id in alerts_by_id and alerts_by_id[item_c.id]["isExpired"] is True

        # ------------------------------------------------------------------
        # Scenario 6: Editing OLDER purchase (p1) must NOT overwrite item_a's
        # expiry date from newer purchase (p2)
        # ------------------------------------------------------------------
        res_edit_p1 = client.patch(
            f"/api/purchases/{p1_id}",
            json={
                "date": p1_date,
                "paidAmount": 0,
                "items": [
                    {"itemId": item_a.id, "quantity": 2, "cost": 50, "expiryDate": expired_date.isoformat()},
                    {"itemId": item_b.id, "quantity": 2, "cost": 50, "expiryDate": near_expiry_date.isoformat()},
                    {"itemId": item_c.id, "quantity": 2, "cost": 50, "expiryDate": near_expiry_date.isoformat()},
                ],
            },
        )
        assert res_edit_p1.status_code == 200, res_edit_p1.text

        db.expire_all()
        # item_a must still have p2's newer_future_date!
        assert db.query(models.Item).get(item_a.id).expiry_date == newer_future_date
        # item_b only appears in p1, so it gets near_expiry_date
        assert db.query(models.Item).get(item_b.id).expiry_date == near_expiry_date
        # item_c still has p2's expired_date
        assert db.query(models.Item).get(item_c.id).expiry_date == expired_date

        # Verify historical PurchaseItem on p1 did not trigger stale alert for item_a!
        alerts_by_id = {a["itemId"]: a for a in client.get("/api/notifications/expiry-alerts").json()}
        assert item_a.id not in alerts_by_id, "Historical PurchaseItem leaked outdated alert for item_a!"
        assert item_b.id in alerts_by_id

        # ------------------------------------------------------------------
        # Scenario 7: Failed transaction atomicity
        # Attempt to create a purchase with item_a (clearing expiry) + nonexistent item 99999999
        # ------------------------------------------------------------------
        res_fail = client.post(
            "/api/purchases",
            json={
                "total_amount": 100,
                "paid_amount": 0,
                "items": [
                    {"item_id": item_a.id, "quantity": 1, "cost": 50, "expiry_date": None},
                    {"item_id": 99999999, "quantity": 1, "cost": 50, "expiry_date": None},
                ],
            },
        )
        assert res_fail.status_code == 400
        db.expire_all()
        assert db.query(models.Item).get(item_a.id).expiry_date == newer_future_date

        # ------------------------------------------------------------------
        # Scenario 8: Deleting NEWER purchase (p2) restores previous valid
        # purchase (p1) expiry dates for item_a and item_c
        # ------------------------------------------------------------------
        res_del_p2 = client.delete(f"/api/purchases/{p2_id}")
        assert res_del_p2.status_code == 200, res_del_p2.text
        created_purchase_ids.remove(p2_id)

        db.expire_all()
        # item_a restored to p1's expired_date; item_c restored to p1's near_expiry_date
        assert db.query(models.Item).get(item_a.id).expiry_date == expired_date
        assert db.query(models.Item).get(item_c.id).expiry_date == near_expiry_date

        # Verify notifications reflect restored expiry dates
        alerts_by_id = {a["itemId"]: a for a in client.get("/api/notifications/expiry-alerts").json()}
        assert item_a.id in alerts_by_id and alerts_by_id[item_a.id]["isExpired"] is True
        assert item_c.id in alerts_by_id and alerts_by_id[item_c.id]["isExpired"] is False

        # Deleting p1 (the last remaining purchase) clears expiry_date to NULL
        res_del_p1 = client.delete(f"/api/purchases/{p1_id}")
        assert res_del_p1.status_code == 200, res_del_p1.text
        created_purchase_ids.remove(p1_id)

        db.expire_all()
        assert db.query(models.Item).get(item_a.id).expiry_date is None
        assert db.query(models.Item).get(item_b.id).expiry_date is None
        assert db.query(models.Item).get(item_c.id).expiry_date is None

        alerts_by_id = {a["itemId"]: a for a in client.get("/api/notifications/expiry-alerts").json()}
        assert item_a.id not in alerts_by_id
        assert item_b.id not in alerts_by_id
        assert item_c.id not in alerts_by_id

    finally:
        _cleanup_test_records(db, created_item_ids, created_purchase_ids)
        db.close()
