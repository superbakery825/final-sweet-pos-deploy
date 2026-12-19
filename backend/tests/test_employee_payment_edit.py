"""
Tests for Employee Payment creation, complete editing, financial ledger integrity,
cash/bank balance reconciliation, and chronological ordering.
"""
from datetime import datetime, timedelta, timezone, date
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


def test_employee_payment_full_edit_and_ledger_integrity(client):
    db = SessionLocal()
    suffix = uuid.uuid4().hex[:8]
    emp1 = models.Employee(
        name=f"EmpOne_{suffix}",
        salary=Decimal("30000.00"),
        previous_balance=Decimal("0.00"),
        status="active",
        joining_date=date(2025, 1, 1),
    )
    emp2 = models.Employee(
        name=f"EmpTwo_{suffix}",
        salary=Decimal("45000.00"),
        previous_balance=Decimal("0.00"),
        status="active",
        joining_date=date(2025, 1, 1),
    )
    bank = models.BankAccount(
        bank_name=f"TestBank_{suffix}",
        account_number=f"ACC-{suffix}",
        balance=Decimal("50000.00"),
    )
    db.add_all([emp1, emp2, bank])

    cash_rec = db.query(models.CashBalance).first()
    if not cash_rec:
        cash_rec = models.CashBalance(balance=Decimal("10000.00"))
        db.add(cash_rec)
    db.commit()
    db.refresh(emp1)
    db.refresh(emp2)
    db.refresh(bank)
    db.refresh(cash_rec)

    initial_cash = Decimal(str(cash_rec.balance))
    initial_bank = Decimal(str(bank.balance))
    created_salary_ids = []

    try:
        # 1. Create an employee payment (Cash)
        res = client.post(
            f"/api/employees/{emp1.id}/payments",
            json={
                "amount": 5000,
                "paymentDate": "2026-12-10",
                "paymentMethod": "cash",
                "notes": "Initial cash payout",
            },
        )
        assert res.status_code == 201, res.text
        sal = res.json()
        sal_id = sal["id"]
        created_salary_ids.append(sal_id)
        assert Decimal(str(sal["amount"])) == Decimal("5000.00")
        assert sal["paymentMethod"] == "cash"
        assert sal["notes"] == "Initial cash payout"

        db.expire_all()
        assert Decimal(str(db.query(models.CashBalance).first().balance)) == initial_cash - Decimal("5000.00")
        fts = db.query(models.FinancialTransaction).filter(
            models.FinancialTransaction.reference_type == "salary",
            models.FinancialTransaction.reference_id == sal_id,
        ).all()
        assert len(fts) == 1
        assert Decimal(str(fts[0].amount)) == Decimal("5000.00")
        assert fts[0].account_type == "cash"
        assert fts[0].notes == "Initial cash payout"

        # 2. Edit only the payment amount
        res = client.put(f"/api/salaries/{sal_id}", json={"amount": 6500})
        assert res.status_code == 200, res.text
        assert res.json()["id"] == sal_id
        assert Decimal(str(res.json()["amount"])) == Decimal("6500.00")
        db.expire_all()
        assert Decimal(str(db.query(models.CashBalance).first().balance)) == initial_cash - Decimal("6500.00")

        # 3. Edit the payment date
        res = client.put(f"/api/salaries/{sal_id}", json={"paymentDate": "2026-11-15"})
        assert res.status_code == 200, res.text
        updated = res.json()
        assert str(updated["paymentDate"]).startswith("2026-11-15")
        assert updated["month"] == "November 2026"
        db.expire_all()
        ft = db.query(models.FinancialTransaction).filter(
            models.FinancialTransaction.reference_type == "salary",
            models.FinancialTransaction.reference_id == sal_id,
        ).one()
        assert ft.date.strftime("%Y-%m-%d") == "2026-11-15"

        # 4. Change payment method from Cash to Bank Transfer
        res = client.put(
            f"/api/salaries/{sal_id}",
            json={"paymentMethod": "bank", "bankAccountId": bank.id},
        )
        assert res.status_code == 200, res.text
        updated = res.json()
        assert updated["paymentMethod"] == "bank"
        assert updated["bankAccountId"] == bank.id
        db.expire_all()
        assert Decimal(str(db.query(models.CashBalance).first().balance)) == initial_cash
        assert Decimal(str(db.query(models.BankAccount).filter(models.BankAccount.id == bank.id).first().balance)) == initial_bank - Decimal("6500.00")
        ft = db.query(models.FinancialTransaction).filter(
            models.FinancialTransaction.reference_type == "salary",
            models.FinancialTransaction.reference_id == sal_id,
        ).one()
        assert ft.account_type == "bank"
        assert ft.bank_account_id == bank.id

        # 5. Change payment method from Bank Transfer back to Cash
        res = client.put(
            f"/api/salaries/{sal_id}",
            json={"paymentMethod": "cash", "bankAccountId": None},
        )
        assert res.status_code == 200, res.text
        updated = res.json()
        assert updated["paymentMethod"] == "cash"
        assert updated["bankAccountId"] is None
        db.expire_all()
        assert Decimal(str(db.query(models.CashBalance).first().balance)) == initial_cash - Decimal("6500.00")
        assert Decimal(str(db.query(models.BankAccount).filter(models.BankAccount.id == bank.id).first().balance)) == initial_bank

        # 6. Edit only payment notes -> balances unchanged
        res = client.put(f"/api/salaries/{sal_id}", json={"notes": "Updated note only"})
        assert res.status_code == 200, res.text
        assert res.json()["notes"] == "Updated note only"
        db.expire_all()
        assert Decimal(str(db.query(models.CashBalance).first().balance)) == initial_cash - Decimal("6500.00")
        assert Decimal(str(db.query(models.BankAccount).filter(models.BankAccount.id == bank.id).first().balance)) == initial_bank
        ft = db.query(models.FinancialTransaction).filter(
            models.FinancialTransaction.reference_type == "salary",
            models.FinancialTransaction.reference_id == sal_id,
        ).one()
        assert ft.notes == "Updated note only"

        # 7. Edit multiple fields simultaneously (employee, date, amount, method, bank, notes)
        res = client.put(
            f"/api/salaries/{sal_id}",
            json={
                "employeeId": emp2.id,
                "paymentDate": "2026-12-12",
                "amount": 8000,
                "paymentMethod": "bank",
                "bankAccountId": bank.id,
                "notes": "Transferred to emp2 via bank",
            },
        )
        assert res.status_code == 200, res.text
        updated = res.json()
        assert updated["id"] == sal_id
        assert updated["employeeId"] == emp2.id
        assert str(updated["paymentDate"]).startswith("2026-12-12")
        assert Decimal(str(updated["amount"])) == Decimal("8000.00")
        assert updated["paymentMethod"] == "bank"
        assert updated["bankAccountId"] == bank.id
        assert updated["notes"] == "Transferred to emp2 via bank"

        db.expire_all()
        assert Decimal(str(db.query(models.CashBalance).first().balance)) == initial_cash
        assert Decimal(str(db.query(models.BankAccount).filter(models.BankAccount.id == bank.id).first().balance)) == initial_bank - Decimal("8000.00")
        fts = db.query(models.FinancialTransaction).filter(
            models.FinancialTransaction.reference_type == "salary",
            models.FinancialTransaction.reference_id == sal_id,
        ).all()
        assert len(fts) == 1
        assert emp2.name in (fts[0].description or "")

        # 8. Verify employee statements reflect the reassignment & amount
        sum1 = client.get(f"/api/employees/{emp1.id}/payroll-summary?startDate=2026-12-01&endDate=2026-12-20").json()
        sum2 = client.get(f"/api/employees/{emp2.id}/payroll-summary?startDate=2026-12-01&endDate=2026-12-20").json()
        assert sum1["partialWithdrawals"] == 0.0
        assert sum2["partialWithdrawals"] == 8000.0

        # 9. Verify validation rejects invalid edits without corrupting state
        bad_amount = client.put(f"/api/salaries/{sal_id}", json={"amount": -100})
        assert bad_amount.status_code == 400
        bad_bank = client.put(f"/api/salaries/{sal_id}", json={"paymentMethod": "bank", "bankAccountId": None})
        assert bad_bank.status_code == 400
        bad_method = client.put(f"/api/salaries/{sal_id}", json={"paymentMethod": "crypto"})
        assert bad_method.status_code == 400
        bad_emp = client.put(f"/api/salaries/{sal_id}", json={"employeeId": 99999999})
        assert bad_emp.status_code == 404

        # 10. Chronological ordering check (add an earlier payment for emp2)
        res2 = client.post(
            f"/api/employees/{emp2.id}/payments",
            json={
                "amount": 1000,
                "paymentDate": "2026-12-05",
                "paymentMethod": "cash",
                "notes": "Earlier payment",
            },
        )
        assert res2.status_code == 201, res2.text
        created_salary_ids.append(res2.json()["id"])

        sum2_ordered = client.get(f"/api/employees/{emp2.id}/payroll-summary?startDate=2026-12-01&endDate=2026-12-20").json()
        dates = [str(p["paymentDate"])[:10] for p in sum2_ordered["payments"]]
        assert dates == ["2026-12-12", "2026-12-05"]
    finally:
        # Clean up test records and restore cash balance
        db.expire_all()
        for sid in created_salary_ids:
            db.query(models.FinancialTransaction).filter(
                models.FinancialTransaction.reference_type == "salary",
                models.FinancialTransaction.reference_id == sid,
            ).delete()
            db.query(models.Salary).filter(models.Salary.id == sid).delete()
        db.query(models.BankAccount).filter(models.BankAccount.id == bank.id).delete()
        db.query(models.Employee).filter(models.Employee.id.in_([emp1.id, emp2.id])).delete()
        cash_final = db.query(models.CashBalance).first()
        if cash_final:
            cash_final.balance = initial_cash
        db.commit()
        db.close()
