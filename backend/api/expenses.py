from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session
from decimal import Decimal, ROUND_HALF_UP
from typing import List, Optional, Dict, Any
from datetime import datetime, date

from backend.database import get_db
from backend import models
from backend.api.auth import require_admin

router = APIRouter(prefix="/expenses", tags=["Expenses"])

def round2(value):
    if value is None:
        return Decimal('0.00')
    return Decimal(str(value)).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)

def serialize_expense(exp: models.Expense) -> Dict[str, Any]:
    return {
        "id": exp.id,
        "date": exp.date.isoformat() if isinstance(exp.date, (date, datetime)) else str(exp.date),
        "category": exp.category,
        "description": exp.description or "",
        "amount": float(exp.amount),
        "paymentMethod": exp.payment_method or "cash",
        "payment_method": exp.payment_method or "cash",
        "bankAccountId": exp.bank_account_id,
        "bank_account_id": exp.bank_account_id,
        "notes": exp.notes or "",
    }

@router.get("")
def get_expenses(
    start_date: Optional[str] = Query(None, alias="startDate"),
    end_date: Optional[str] = Query(None, alias="endDate"),
    category: Optional[str] = Query(None),
    db: Session = Depends(get_db)
):
    query = db.query(models.Expense)
    if isinstance(start_date, str) and start_date.strip():
        query = query.filter(models.Expense.date >= start_date.strip())
    if isinstance(end_date, str) and end_date.strip():
        query = query.filter(models.Expense.date <= end_date.strip())
    if isinstance(category, str) and category.strip() and category.strip().lower() != "all":
        query = query.filter(models.Expense.category.ilike(category.strip()))
        
    expenses = query.order_by(models.Expense.date.desc(), models.Expense.id.desc()).all()
    return [serialize_expense(exp) for exp in expenses]

@router.post("", status_code=status.HTTP_201_CREATED)
def create_expense(data: Dict[str, Any], db: Session = Depends(get_db)):
    amount = round2(data.get("amount") or 0)
    category = data.get("category")
    if not category:
        raise HTTPException(status_code=400, detail="Category is required")
    if amount <= 0:
        raise HTTPException(status_code=400, detail="Amount must be greater than zero")

    exp_date_str = data.get("date")
    if exp_date_str:
        if isinstance(exp_date_str, str) and len(exp_date_str) >= 10:
            exp_date = datetime.strptime(exp_date_str[:10], "%Y-%m-%d").date()
        else:
            exp_date = datetime.now().date()
    else:
        exp_date = datetime.now().date()

    payment_method = data.get("paymentMethod") or data.get("payment_method") or "cash"
    bank_account_id = data.get("bankAccountId") or data.get("bank_account_id")
    if bank_account_id:
        bank_account_id = int(bank_account_id)

    if payment_method == "bank" and not bank_account_id:
        raise HTTPException(status_code=400, detail="Bank account required for bank expense")

    # Deduct from cash or bank
    if payment_method == "cash":
        cash = db.query(models.CashBalance).with_for_update().first()
        if not cash:
            cash = models.CashBalance(balance=0)
            db.add(cash)
            db.flush()
        cash.balance = round2(cash.balance) - amount
    elif payment_method == "bank":
        bank = db.query(models.BankAccount).filter(models.BankAccount.id == bank_account_id).with_for_update().first()
        if not bank:
            raise HTTPException(status_code=404, detail="Bank account not found")
        bank.balance = round2(bank.balance) - amount

    exp = models.Expense(
        date=exp_date,
        category=category.strip(),
        description=data.get("description") or "",
        amount=amount,
        payment_method=payment_method,
        bank_account_id=bank_account_id if payment_method == "bank" else None,
        notes=data.get("notes") or ""
    )
    db.add(exp)
    db.flush()

    # Create financial transaction log
    ft = models.FinancialTransaction(
        account_type=payment_method,
        bank_account_id=bank_account_id if payment_method == "bank" else None,
        transaction_type="expense",
        entry_side="debit",
        amount=amount,
        description=f"Expense [{exp.category}]: {exp.description}".strip(),
        reference_id=exp.id,
        reference_type="expense"
    )
    db.add(ft)

    db.commit()
    db.refresh(exp)
    return serialize_expense(exp)

@router.put("/{expense_id}", dependencies=[Depends(require_admin)])
def update_expense(expense_id: int, data: Dict[str, Any], db: Session = Depends(get_db)):
    exp = db.query(models.Expense).filter(models.Expense.id == expense_id).with_for_update().first()
    if not exp:
        raise HTTPException(status_code=404, detail="Expense not found")

    old_amount = round2(exp.amount)
    old_method = exp.payment_method
    old_bank_id = exp.bank_account_id

    # Refund old payment
    if old_method == "cash":
        cash = db.query(models.CashBalance).with_for_update().first()
        if cash:
            cash.balance = round2(cash.balance) + old_amount
    elif old_method == "bank" and old_bank_id:
        bank = db.query(models.BankAccount).filter(models.BankAccount.id == old_bank_id).with_for_update().first()
        if bank:
            bank.balance = round2(bank.balance) + old_amount

    # Apply new values
    if "category" in data and data["category"]:
        exp.category = data["category"].strip()
    if "description" in data:
        exp.description = data["description"]
    if "notes" in data:
        exp.notes = data["notes"]
    if "date" in data and data["date"]:
        d_str = str(data["date"])
        exp.date = datetime.strptime(d_str[:10], "%Y-%m-%d").date()

    new_amount = round2(data["amount"]) if "amount" in data else old_amount
    if new_amount <= 0:
        raise HTTPException(status_code=400, detail="Amount must be greater than zero")
    new_method = data.get("paymentMethod") or data.get("payment_method") or old_method
    new_bank_id = data.get("bankAccountId") or data.get("bank_account_id") or old_bank_id
    if new_bank_id:
        new_bank_id = int(new_bank_id)

    exp.amount = new_amount
    exp.payment_method = new_method
    exp.bank_account_id = new_bank_id if new_method == "bank" else None

    # Deduct new payment
    if new_method == "cash":
        cash = db.query(models.CashBalance).with_for_update().first()
        if not cash:
            cash = models.CashBalance(balance=0)
            db.add(cash)
            db.flush()
        cash.balance = round2(cash.balance) - new_amount
    elif new_method == "bank":
        bank = db.query(models.BankAccount).filter(models.BankAccount.id == new_bank_id).with_for_update().first()
        if not bank:
            raise HTTPException(status_code=404, detail="Bank account not found")
        bank.balance = round2(bank.balance) - new_amount

    # Update linked financial transaction
    ft = db.query(models.FinancialTransaction).filter(
        models.FinancialTransaction.reference_id == exp.id,
        models.FinancialTransaction.reference_type == "expense"
    ).first()
    if ft:
        ft.amount = new_amount
        ft.account_type = new_method
        ft.bank_account_id = new_bank_id if new_method == "bank" else None
        ft.entry_side = "credit"
        ft.description = f"Expense [{exp.category}]: {exp.description}".strip()

    db.commit()
    db.refresh(exp)
    return serialize_expense(exp)

@router.delete("/{expense_id}", dependencies=[Depends(require_admin)])
def delete_expense(expense_id: int, db: Session = Depends(get_db)):
    exp = db.query(models.Expense).filter(models.Expense.id == expense_id).with_for_update().first()
    if not exp:
        raise HTTPException(status_code=404, detail="Expense not found")

    amount = round2(exp.amount)
    method = exp.payment_method
    bank_id = exp.bank_account_id

    # Refund cash or bank balance
    if method == "cash":
        cash = db.query(models.CashBalance).with_for_update().first()
        if cash:
            cash.balance = round2(cash.balance) + amount
    elif method == "bank" and bank_id:
        bank = db.query(models.BankAccount).filter(models.BankAccount.id == bank_id).with_for_update().first()
        if bank:
            bank.balance = round2(bank.balance) + amount

    # Delete linked financial transaction
    db.query(models.FinancialTransaction).filter(
        models.FinancialTransaction.reference_id == exp.id,
        models.FinancialTransaction.reference_type == "expense"
    ).delete()

    db.delete(exp)
    db.commit()
    return {"ok": True, "message": "Expense deleted"}
