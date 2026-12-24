from fastapi import APIRouter, Depends, HTTPException, Query, status, Response, Request
from sqlalchemy import func, or_, asc, desc
from sqlalchemy.orm import Session
from decimal import Decimal, ROUND_HALF_UP
from typing import List, Optional, Dict, Any
from datetime import datetime, date, timedelta, timezone

from backend.database import get_db
from backend import models, schemas
from backend.api.auth import require_admin
from backend.services.financial_service import lock_bank_pair_ordered

router = APIRouter(tags=["Banking & Finance"])

def round2(value):
    if value is None:
        return Decimal('0.00')
    return Decimal(str(value)).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)

def serialize_bank_account(b: models.BankAccount) -> Dict[str, Any]:
    return {
        "id": b.id,
        "name": b.bank_name,
        "bankName": b.bank_name,
        "bank_name": b.bank_name,
        "accountNumber": b.account_number or "",
        "account_number": b.account_number or "",
        "balance": float(b.balance or 0),
    }

# ==========================================
# 1. Bank Accounts CRUD
# ==========================================

@router.get("/bank-accounts")
def get_bank_accounts(db: Session = Depends(get_db)):
    accounts = db.query(models.BankAccount).order_by(models.BankAccount.id.asc()).all()
    return [serialize_bank_account(b) for b in accounts]

@router.post("/bank-accounts", status_code=status.HTTP_201_CREATED, dependencies=[Depends(require_admin)])
def create_bank_account(data: Dict[str, Any], db: Session = Depends(get_db)):
    bank_name = data.get("bankName") or data.get("bank_name") or data.get("name")
    if not bank_name:
        raise HTTPException(status_code=400, detail="Bank name is required")
        
    account_number = data.get("accountNumber") or data.get("account_number") or ""
    balance = round2(data.get("balance") or 0)
    
    bank = models.BankAccount(
        bank_name=bank_name.strip(),
        account_number=account_number.strip(),
        balance=balance
    )
    db.add(bank)
    db.commit()
    db.refresh(bank)
    return serialize_bank_account(bank)

@router.get("/bank-accounts/{bank_id}")
def get_bank_account(bank_id: int, db: Session = Depends(get_db)):
    bank = db.query(models.BankAccount).filter(models.BankAccount.id == bank_id).first()
    if not bank:
        raise HTTPException(status_code=404, detail="Bank account not found")
    return serialize_bank_account(bank)

@router.put("/bank-accounts/{bank_id}", dependencies=[Depends(require_admin)])
def update_bank_account(bank_id: int, data: Dict[str, Any], db: Session = Depends(get_db)):
    bank = db.query(models.BankAccount).filter(models.BankAccount.id == bank_id).with_for_update().first()
    if not bank:
        raise HTTPException(status_code=404, detail="Bank account not found")
        
    bank_name = data.get("bankName") or data.get("bank_name") or data.get("name")
    if bank_name:
        bank.bank_name = bank_name.strip()
    if "accountNumber" in data or "account_number" in data:
        bank.account_number = str(data.get("accountNumber") or data.get("account_number") or "").strip()
    if "balance" in data:
        old_bal = round2(bank.balance)
        new_bal = round2(data["balance"])
        delta = new_bal - old_bal
        bank.balance = new_bal
        if delta != 0:
            adj_tx = models.FinancialTransaction(
                account_type="bank",
                bank_account_id=bank.id,
                transaction_type="bank_adjustment",
                amount=abs(delta),
                notes=f"Direct balance adjustment from {old_bal} to {new_bal} (Delta: {delta:+.2f})",
                description=f"Bank Balance Adjustment - {bank.bank_name}: {delta:+.2f}",
                reference_id=bank.id,
                reference_type="bank_account",
                date=datetime.now()
            )
            db.add(adj_tx)
        
    db.commit()
    db.refresh(bank)
    return serialize_bank_account(bank)

@router.delete("/bank-accounts/{bank_id}", dependencies=[Depends(require_admin)])
def delete_bank_account(bank_id: int, db: Session = Depends(get_db)):
    bank = db.query(models.BankAccount).filter(models.BankAccount.id == bank_id).first()
    if not bank:
        raise HTTPException(status_code=404, detail="Bank account not found")
        
    # Check if any financial transactions reference this bank
    has_tx = db.query(models.FinancialTransaction).filter(models.FinancialTransaction.bank_account_id == bank_id).first()
    if has_tx:
        raise HTTPException(status_code=400, detail="Cannot delete bank account with existing transaction history.")
        
    db.delete(bank)
    db.commit()
    return {"ok": True, "message": "Bank account deleted"}

# ==========================================
# 2. Cash Balance
# ==========================================

@router.get("/cash-balance")
def get_cash_balance(db: Session = Depends(get_db)):
    cash = db.query(models.CashBalance).first()
    bal = float(cash.balance if cash else 0)
    return {"balance": bal, "cashBalance": bal}

# ==========================================
# 3. Finance Overview
# ==========================================

@router.get("/finance/overview")
def get_finance_overview(db: Session = Depends(get_db)):
    cash = db.query(models.CashBalance).first()
    cash_bal = float(cash.balance if cash else 0)
    
    bank_accounts = db.query(models.BankAccount).order_by(models.BankAccount.id.asc()).all()
    bank_list = [serialize_bank_account(b) for b in bank_accounts]
    total_bank = sum(b["balance"] for b in bank_list)
    
    return {
        "cashBalance": cash_bal,
        "bankAccounts": bank_list,
        "totalBalance": cash_bal + total_bank,
    }

# ==========================================
# 4. Finance Transfers
# ==========================================

@router.get("/finance/transfers")
def get_transfers(db: Session = Depends(get_db)):
    transfers = db.query(models.AccountTransfer).order_by(models.AccountTransfer.id.desc()).all()
    banks_map = {b.id: b.bank_name for b in db.query(models.BankAccount).all()}
    result = []
    for t in transfers:
        from_name = banks_map.get(t.from_bank_id, "Bank") if t.from_type == "bank" else "Cash"
        to_name = banks_map.get(t.to_bank_id, "Bank") if t.to_type == "bank" else "Cash"
        result.append({
            "id": t.id,
            "date": t.date.isoformat() if t.date else None,
            "fromType": t.from_type,
            "fromBankId": t.from_bank_id,
            "fromBankName": from_name,
            "toType": t.to_type,
            "toBankId": t.to_bank_id,
            "toBankName": to_name,
            "amount": float(t.amount),
            "notes": t.notes or "",
        })
    return result

@router.post("/finance/transfers", status_code=status.HTTP_201_CREATED)
def create_transfer(data: Dict[str, Any], db: Session = Depends(get_db)):
    from backend.services.financial_service import lock_cash_balance, lock_bank_account, lock_bank_pair_ordered, d2
    from_type = data.get("fromType") or data.get("from_type")
    to_type = data.get("toType") or data.get("to_type")
    from_bank_id = data.get("fromBankId") or data.get("from_bank_id")
    to_bank_id = data.get("toBankId") or data.get("to_bank_id")
    amount = d2(data.get("amount") or 0)
    notes = data.get("notes") or ""

    if amount <= 0:
        raise HTTPException(status_code=400, detail="Transfer amount must be greater than zero")
    if from_type not in ["cash", "bank"] or to_type not in ["cash", "bank"]:
        raise HTTPException(status_code=400, detail="Invalid transfer accounts")
    if from_type == to_type and from_bank_id == to_bank_id:
        raise HTTPException(status_code=400, detail="Source and destination cannot be the same")

    # Acquire locks deterministically to prevent AB-BA deadlocks (CON-03 / BCON-02)
    if from_type == "bank" and to_type == "bank":
        if not from_bank_id or not to_bank_id:
            raise HTTPException(status_code=400, detail="Both source and destination bank accounts are required.")
        bank_from, bank_to = lock_bank_pair_ordered(db, int(from_bank_id), int(to_bank_id))
        bank_from.balance = d2(bank_from.balance) - amount
        bank_to.balance = d2(bank_to.balance) + amount
        from_name = bank_from.bank_name
        to_name = bank_to.bank_name
    elif from_type == "cash" and to_type == "bank":
        cash = lock_cash_balance(db)
        bank_to = lock_bank_account(db, int(to_bank_id) if to_bank_id else None, required=True)
        cash.balance = d2(cash.balance) - amount
        bank_to.balance = d2(bank_to.balance) + amount
        from_name = "Cash"
        to_name = bank_to.bank_name
    elif from_type == "bank" and to_type == "cash":
        cash = lock_cash_balance(db)
        bank_from = lock_bank_account(db, int(from_bank_id) if from_bank_id else None, required=True)
        bank_from.balance = d2(bank_from.balance) - amount
        cash.balance = d2(cash.balance) + amount
        from_name = bank_from.bank_name
        to_name = "Cash"
    else:
        raise HTTPException(status_code=400, detail="Cannot transfer cash to cash")

    # Record transfer
    transfer = models.AccountTransfer(
        from_type=from_type,
        from_bank_id=from_bank_id if from_type == "bank" else None,
        to_type=to_type,
        to_bank_id=to_bank_id if to_type == "bank" else None,
        amount=amount,
        notes=notes
    )
    db.add(transfer)
    db.flush()

    note_clean = f": {notes.strip()}" if notes and notes.strip() else ""

    # Log in FinancialTransaction with explicit sender and receiver bank names
    ft_out = models.FinancialTransaction(
        account_type=from_type,
        bank_account_id=from_bank_id if from_type == "bank" else None,
        transaction_type="transfer_out",
        amount=amount,
        description=f"Transfer to {to_name} (From: {from_name}){note_clean}".strip(),
        notes=notes,
        reference_id=transfer.id,
        reference_type="transfer"
    )
    ft_in = models.FinancialTransaction(
        account_type=to_type,
        bank_account_id=to_bank_id if to_type == "bank" else None,
        transaction_type="transfer_in",
        amount=amount,
        description=f"Transfer from {from_name} (To: {to_name}){note_clean}".strip(),
        notes=notes,
        reference_id=transfer.id,
        reference_type="transfer"
    )
    db.add(ft_out)
    db.add(ft_in)

    db.commit()
    db.refresh(transfer)
    return {"id": transfer.id, "success": True}

# ==========================================
# 5. Finance Statement
# ==========================================

def _classify_statement_tx(tx) -> tuple[float, float, float]:
    # In Cash / Bank statement conventions:
    # Outflow (withdrawal / payment / salary / expense / purchase / sale_return) -> Debit (-amt)
    # Inflow (deposit / sale / customer_receipt / purchase_return) -> Credit (+amt)
    amt = float(tx.amount or 0)
    tx_type_lower = (tx.transaction_type or "").lower()
    entry_side = (getattr(tx, "entry_side", None) or "").strip().lower()
    notes_upper = f"{tx.notes or ''} {tx.description or ''}".upper()

    if tx_type_lower in ["salary", "expense", "purchase", "vendor_payment", "sale_return", "transfer_out"]:
        is_inflow = False
    elif tx_type_lower in ["sale", "customer_receipt", "purchase_return", "transfer_in"]:
        is_inflow = True
    elif tx_type_lower == "journal_entry":
        if entry_side in ("debit", "credit"):
            is_inflow = entry_side == "debit"
        else:
            is_inflow = amt > 0 or ("DEBIT:" in notes_upper and amt >= 0)
    elif tx_type_lower in ["customer_journal", "vendor_journal"]:
        # For party journals with cash/bank offset: DEBIT party = cash/bank paid out; CREDIT party = cash/bank received in
        if entry_side in ("debit", "credit"):
            is_inflow = entry_side == "credit"
        else:
            is_inflow = "DEBIT" not in notes_upper
    elif tx_type_lower == "bank_adjustment":
        if entry_side in ("debit", "credit"):
            is_inflow = entry_side == "credit"
        else:
            is_inflow = "DELTA: -" not in notes_upper and ":-" not in notes_upper.replace(" ", "") and amt >= 0
    else:
        is_inflow = amt >= 0

    abs_amt = abs(amt)
    debit_val = 0.0 if is_inflow else abs_amt
    credit_val = abs_amt if is_inflow else 0.0
    signed_amt = abs_amt if is_inflow else -abs_amt
    return debit_val, credit_val, signed_amt


@router.get("/finance/statement")
def get_statement(
    bank_account_id: Optional[str] = Query(None, alias="bankAccountId"),
    limit: int = Query(50, ge=1, le=100),
    offset: int = Query(0, ge=0),
    start_date: Optional[datetime] = Query(None),
    end_date: Optional[datetime] = Query(None),
    startDate: Optional[datetime] = Query(None),
    endDate: Optional[datetime] = Query(None),
    db: Session = Depends(get_db),
    response: Response = None
):
    query = db.query(models.FinancialTransaction).filter(
        models.FinancialTransaction.account_type.in_(["cash", "bank"])
    )
    
    if bank_account_id == "cash":
        query = query.filter(models.FinancialTransaction.account_type == "cash")
    elif bank_account_id and bank_account_id.isdigit():
        query = query.filter(
            models.FinancialTransaction.account_type == "bank",
            models.FinancialTransaction.bank_account_id == int(bank_account_id)
        )
    start_val = start_date if isinstance(start_date, datetime) else (startDate if isinstance(startDate, datetime) else None)
    end_val = end_date if isinstance(end_date, datetime) else (endDate if isinstance(endDate, datetime) else None)

    now_local = datetime.now()
    if start_val is None:
        start_val = now_local - timedelta(days=30)
    elif start_val.tzinfo:
        start_val = start_val.replace(tzinfo=None)

    if end_val is None:
        end_val = now_local.replace(hour=23, minute=59, second=59, microsecond=999999)
    else:
        if end_val.tzinfo:
            end_val = end_val.replace(tzinfo=None)
        if end_val.hour == 0 and end_val.minute == 0 and end_val.second == 0:
            end_val = end_val.replace(hour=23, minute=59, second=59, microsecond=999999)

    query = query.filter(
        models.FinancialTransaction.date >= start_val,
        models.FinancialTransaction.date <= end_val
    )

    limit_val = int(limit) if isinstance(limit, (int, str)) and str(limit).isdigit() else 50
    offset_val = int(offset) if isinstance(offset, (int, str)) and str(offset).isdigit() else 0
    total = query.count()
    txs = query.order_by(models.FinancialTransaction.date.desc(), models.FinancialTransaction.id.desc()).offset(offset_val).limit(limit_val).all()
    
    # Pre-fetch transfers and bank accounts to enrich descriptions with sender/receiver bank names
    transfer_ids = [tx.reference_id for tx in txs if tx.reference_id and (tx.reference_type == "transfer" or tx.transaction_type in ["transfer_in", "transfer_out"])]
    transfers_map = {}
    if transfer_ids:
        transfers_list = db.query(models.AccountTransfer).filter(models.AccountTransfer.id.in_(transfer_ids)).all()
        transfers_map = {t.id: t for t in transfers_list}
    banks_map = {b.id: b for b in db.query(models.BankAccount).all()}

    result = []
    for tx in txs:
        amt = float(tx.amount or 0)
        desc = tx.description or ""
        cust_name = ""
        vend_name = ""
        receipt_no = tx.reference_id or tx.id

        # Enhance transfer description with sender or receiver bank
        if (tx.reference_type == "transfer" or tx.transaction_type in ["transfer_in", "transfer_out"]) and tx.reference_id in transfers_map:
            t = transfers_map[tx.reference_id]
            note_text = (t.notes or tx.notes or "").strip()
            if not note_text and desc and ":" in desc:
                potential = desc.split(":", 1)[1].strip()
                if potential and potential.lower() not in ["bank", "cash"]:
                    note_text = potential
            note_suffix = f": {note_text}" if note_text else ""

            # Resolve sender name
            if t.from_type == "bank" and t.from_bank_id and t.from_bank_id in banks_map:
                from_bank_name = banks_map[t.from_bank_id].bank_name
            elif t.from_type == "cash":
                from_bank_name = "Cash"
            else:
                from_bank_name = "Bank"

            # Resolve receiver name
            if t.to_type == "bank" and t.to_bank_id and t.to_bank_id in banks_map:
                to_bank_name = banks_map[t.to_bank_id].bank_name
            elif t.to_type == "cash":
                to_bank_name = "Cash"
            else:
                to_bank_name = "Bank"

            if tx.transaction_type == "transfer_out":
                # Outflow: emphasize receiver bank
                desc = f"Transfer to {to_bank_name} (From: {from_bank_name}){note_suffix}".strip()
            elif tx.transaction_type == "transfer_in":
                # Inflow: emphasize sender bank
                desc = f"Transfer from {from_bank_name} (To: {to_bank_name}){note_suffix}".strip()
            else:
                desc = f"Transfer {from_bank_name} -> {to_bank_name}{note_suffix}".strip()

        elif tx.customer_id:
            c = db.query(models.Customer).filter(models.Customer.id == tx.customer_id).first()
            if c and c.name:
                cust_name = c.name.strip()
                bank_label = f" [{banks_map[tx.bank_account_id].bank_name}]" if tx.bank_account_id and tx.bank_account_id in banks_map else ""
                desc = f"Receipt #{receipt_no} - {cust_name}{bank_label}"
                if tx.notes and tx.notes.strip() and not tx.notes.strip().upper().startswith("RECEIPT"):
                    desc += f" ({tx.notes.strip()})"
        elif tx.vendor_id:
            v = db.query(models.Vendor).filter(models.Vendor.id == tx.vendor_id).first()
            if v and v.name:
                vend_name = v.name.strip()
                bank_label = f" [{banks_map[tx.bank_account_id].bank_name}]" if tx.bank_account_id and tx.bank_account_id in banks_map else ""
                desc = f"Receipt #{receipt_no} - {vend_name}{bank_label}"
                if tx.notes and tx.notes.strip() and not tx.notes.strip().upper().startswith("RECEIPT"):
                    desc += f" ({tx.notes.strip()})"
        elif tx.transaction_type in ["sale", "purchase"]:
            bank_label = f" [{banks_map[tx.bank_account_id].bank_name}]" if tx.bank_account_id and tx.bank_account_id in banks_map else ""
            if bank_label and bank_label not in desc:
                desc = f"{desc}{bank_label}"
        elif not desc:
            desc = (tx.transaction_type or "Transaction").replace('_', ' ').capitalize()

        debit_val, credit_val, signed_amt = _classify_statement_tx(tx)

        result.append({
            "id": tx.id,
            "date": tx.date.isoformat() if tx.date else None,
            "description": desc,
            "transactionType": tx.transaction_type,
            "transaction_type": tx.transaction_type,
            "amount": signed_amt,
            "debit": debit_val,
            "credit": credit_val,
            "accountType": tx.account_type,
            "bankAccountId": tx.bank_account_id,
            "receiptNumber": receipt_no,
            "customerName": cust_name or None,
            "vendorName": vend_name or None,
        })

    if response:
        response.headers["X-Total-Count"] = str(total)

    current_balance = 0.0
    account_name = "Cash Account"
    account_number = None

    if bank_account_id == "cash":
        cb = db.query(models.CashBalance).first()
        current_balance = float(cb.balance) if cb else 0.0
        account_name = "Cash Account"
    elif bank_account_id and str(bank_account_id).isdigit():
        ba = db.query(models.BankAccount).filter(models.BankAccount.id == int(bank_account_id)).first()
        if ba:
            current_balance = float(ba.balance or 0.0)
            account_name = ba.bank_name
            account_number = ba.account_number

    total_credit = 0.0
    total_debit = 0.0
    for period_tx in query.all():
        d_val, c_val, _ = _classify_statement_tx(period_tx)
        total_debit += d_val
        total_credit += c_val

    return {
        "items": result,
        "total": total,
        "limit": limit,
        "offset": offset,
        "accountBalance": current_balance,
        "account_balance": current_balance,
        "accountName": account_name,
        "account_name": account_name,
        "accountNumber": account_number,
        "account_number": account_number,
        "periodCredit": total_credit,
        "periodDebit": total_debit,
    }

@router.post("/finance/journal", status_code=status.HTTP_201_CREATED)
def create_finance_journal(data: Dict[str, Any], db: Session = Depends(get_db)):
    account_type = str(data.get("accountType") or data.get("account_type") or "cash").strip().lower()
    if account_type not in ["cash", "bank"]:
        raise HTTPException(status_code=400, detail="Account type must be 'cash' or 'bank'")

    entry_type = str(data.get("entryType") or data.get("entry_type") or "").strip().lower()
    if entry_type not in ["debit", "credit"]:
        raise HTTPException(status_code=400, detail="Entry type must be 'debit' or 'credit'")

    try:
        amount = round2(Decimal(str(data.get("amount", 0))))
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid amount")

    if amount <= 0:
        raise HTTPException(status_code=400, detail="Amount must be greater than zero")

    bank_account_id = data.get("bankAccountId") or data.get("bank_account_id")
    if account_type == "bank":
        if not bank_account_id:
            raise HTTPException(status_code=400, detail="Bank account is required when account type is Bank")
        bank = db.query(models.BankAccount).filter(models.BankAccount.id == bank_account_id).with_for_update().first()
        if not bank:
            raise HTTPException(status_code=404, detail="Bank account not found")

    date_val = data.get("date") or data.get("transactionDate")
    tx_date = datetime.now()
    if date_val:
        try:
            tx_date = datetime.strptime(str(date_val)[:10], "%Y-%m-%d").replace(
                hour=datetime.now().hour, minute=datetime.now().minute, second=datetime.now().second
            )
        except Exception:
            tx_date = datetime.now()

    description = str(data.get("description") or data.get("reason") or "").strip()
    if not description:
        description = f"Journal {entry_type.upper()} Adjustment"
    reference = str(data.get("reference") or data.get("referenceNumber") or "").strip()

    # Cash / Bank asset:
    # Debit increases account balance (+ asset)
    # Credit decreases account balance (- asset)
    if account_type == "cash":
        cash = db.query(models.CashBalance).with_for_update().first()
        if not cash:
            cash = models.CashBalance(balance=0)
            db.add(cash)
            db.flush()
        if entry_type == "debit":
            cash.balance = round2(cash.balance) + amount
        else:
            cash.balance = round2(cash.balance) - amount
        updated_balance = float(cash.balance)
    else:
        if entry_type == "debit":
            bank.balance = round2(bank.balance) + amount
        else:
            bank.balance = round2(bank.balance) - amount
        updated_balance = float(bank.balance)

    ref_id = int(reference) if (reference and reference.isdigit()) else None
    ref_note = f" (Ref: {reference})" if reference else ""

    ft = models.FinancialTransaction(
        date=tx_date,
        account_type=account_type,
        bank_account_id=bank_account_id if account_type == "bank" else None,
        transaction_type="journal_entry",
        entry_side=entry_type,
        amount=amount,
        notes=f"{entry_type.upper()}: {description}{ref_note}".strip(),
        description=f"Journal {entry_type.upper()}: {description}{ref_note}".strip(),
        reference_id=ref_id,
        reference_type="journal"
    )
    db.add(ft)
    db.commit()
    db.refresh(ft)

    return {
        "success": True,
        "id": ft.id,
        "accountType": account_type,
        "bankAccountId": bank_account_id if account_type == "bank" else None,
        "entryType": entry_type,
        "amount": float(amount),
        "balance": updated_balance,
        "message": f"{account_type.capitalize()} journal {entry_type} entry recorded successfully"
    }

# ==========================================
# 6. Finance Payments & Customer/Vendor Receipts
# ==========================================

def serialize_payment_history_entry(
    r: models.FinancialTransaction,
    db: Session,
    customers_map: Optional[Dict[int, models.Customer]] = None,
    vendors_map: Optional[Dict[int, models.Vendor]] = None,
    banks_map: Optional[Dict[int, models.BankAccount]] = None,
) -> Dict[str, Any]:
    entity_name = ""
    phone = ""
    customer_id = r.customer_id
    vendor_id = r.vendor_id
    customer_data = None
    vendor_data = None
    bank_data = None

    if customer_id:
        c = customers_map.get(customer_id) if customers_map is not None else db.query(models.Customer).filter(models.Customer.id == customer_id).first()
        if c:
            entity_name = c.name
            phone = c.phone or ""
            customer_data = {
                "id": c.id,
                "name": c.name,
                "phone": c.phone or "",
                "pendingBalance": float(c.pending_balance or 0),
            }
    elif vendor_id:
        v = vendors_map.get(vendor_id) if vendors_map is not None else db.query(models.Vendor).filter(models.Vendor.id == vendor_id).first()
        if v:
            entity_name = v.name
            phone = v.contact or ""
            vendor_data = {
                "id": v.id,
                "name": v.name,
                "contact": v.contact or "",
                "pendingBalance": float(v.pending_balance or 0),
            }

    if r.bank_account_id:
        b = banks_map.get(r.bank_account_id) if banks_map is not None else db.query(models.BankAccount).filter(models.BankAccount.id == r.bank_account_id).first()
        if b:
            bank_data = {
                "id": b.id,
                "bankName": b.bank_name,
                "accountNumber": b.account_number or "",
            }

    # Extract notes cleanly
    notes = r.notes or ""
    if not notes and r.description:
        parts = r.description.split(":", 1)
        if len(parts) > 1:
            notes = parts[1].strip()

    amt = float(r.amount or 0)
    acc_type = r.account_type or "cash"
    dt_str = r.date.strftime("%Y-%m-%d %H:%M") if r.date else ""
    dt_iso = r.date.isoformat() if r.date else ""
    entity_type = "customer" if customer_id else ("vendor" if vendor_id else "unknown")

    return {
        "id": r.id,
        "date": dt_str,
        "isoDate": dt_iso,
        "name": entity_name,
        "entityName": entity_name,
        "entityType": entity_type,
        "entity_type": entity_type,
        "customerId": customer_id,
        "customer_id": customer_id,
        "vendorId": vendor_id,
        "vendor_id": vendor_id,
        "customer": customer_data,
        "vendor": vendor_data,
        "bankAccountId": r.bank_account_id,
        "bank_account_id": r.bank_account_id,
        "bankAccount": bank_data,
        "accountType": acc_type,
        "account_type": acc_type,
        "paymentMethod": acc_type,
        "payment_method": acc_type,
        "amount": amt,
        "notes": notes,
        "description": r.description or "",
        "phone": phone
    }

@router.post("/finance/payments")
def create_payment(data: Dict[str, Any], db: Session = Depends(get_db)):
    mode = str(data.get("mode") or "").strip().lower()
    entity_type = str(data.get("entityType") or data.get("entity_type") or "").strip().lower()
    entity_id = data.get("entityId") or data.get("entity_id") or data.get("id")
    amount = round2(data.get("amount") or 0)
    payment_method = str(data.get("paymentMethod") or data.get("payment_method") or "cash").strip().lower()
    bank_account_id = data.get("bankAccountId") or data.get("bank_account_id")
    notes = data.get("notes") or ""
    date_val = data.get("paymentDate") or data.get("date")

    tx_date = datetime.now()
    if date_val:
        try:
            tx_date = datetime.strptime(str(date_val)[:10], "%Y-%m-%d").replace(
                hour=datetime.now().hour, minute=datetime.now().minute, second=datetime.now().second
            )
        except Exception:
            tx_date = datetime.now()

    if amount <= 0:
        raise HTTPException(status_code=400, detail="Payment amount must be greater than zero")
    if entity_type not in ["customer", "vendor"]:
        raise HTTPException(status_code=400, detail="Invalid entity type")

    # If mode is not explicitly passed, infer from entity_type for backward compatibility
    # customer -> default receive; vendor -> default payment
    if mode not in ["receive", "payment"]:
        mode = "receive" if entity_type == "customer" else "payment"

    bank = None
    if payment_method == "bank":
        if not bank_account_id:
            raise HTTPException(status_code=400, detail="Bank account required for bank transaction")
        bank = db.query(models.BankAccount).filter(models.BankAccount.id == bank_account_id).with_for_update().first()
        if not bank:
            raise HTTPException(status_code=404, detail="Bank account not found")

    if mode == "receive":
        # INFLOW: Cash or Bank increases
        if payment_method == "bank":
            bank.balance = round2(bank.balance) + amount
        else:
            cash = db.query(models.CashBalance).with_for_update().first()
            if not cash:
                cash = models.CashBalance(balance=0)
                db.add(cash)
                db.flush()
            cash.balance = round2(cash.balance) + amount

        if entity_type == "customer":
            customer = db.query(models.Customer).filter(models.Customer.id == entity_id).with_for_update().first()
            if not customer:
                raise HTTPException(status_code=404, detail="Customer not found")
            customer.pending_balance = round2(customer.pending_balance) - amount
            customer.last_visit = tx_date
            party_balance = float(customer.pending_balance)

            ft = models.FinancialTransaction(
                date=tx_date,
                account_type=payment_method,
                bank_account_id=bank_account_id if payment_method == "bank" else None,
                transaction_type="customer_receipt",
                amount=amount,
                notes=notes,
                description=f"Payment received from {customer.name}: {notes}".strip(),
                customer_id=customer.id,
                vendor_id=None
            )
        else:  # entity_type == "vendor"
            vendor = db.query(models.Vendor).filter(models.Vendor.id == entity_id).with_for_update().first()
            if not vendor:
                raise HTTPException(status_code=404, detail="Vendor not found")
            vendor.pending_balance = round2(vendor.pending_balance) + amount
            vendor.last_visit = tx_date
            party_balance = float(vendor.pending_balance)

            ft = models.FinancialTransaction(
                date=tx_date,
                account_type=payment_method,
                bank_account_id=bank_account_id if payment_method == "bank" else None,
                transaction_type="customer_receipt",
                amount=amount,
                notes=notes,
                description=f"Payment received from vendor {vendor.name}: {notes}".strip(),
                customer_id=None,
                vendor_id=vendor.id
            )

        db.add(ft)
        db.commit()
        db.refresh(ft)
        return {
            "success": True,
            "id": ft.id,
            "date": ft.date.isoformat(),
            "message": f"Payment received from {entity_type}",
            "pendingBalance": party_balance,
            "entry": serialize_payment_history_entry(ft, db)
        }

    else:  # mode == "payment"
        # OUTFLOW: Cash or Bank decreases
        if payment_method == "bank":
            bank.balance = round2(bank.balance) - amount
        else:
            cash = db.query(models.CashBalance).with_for_update().first()
            if not cash:
                cash = models.CashBalance(balance=0)
                db.add(cash)
                db.flush()
            cash.balance = round2(cash.balance) - amount

        if entity_type == "vendor":
            vendor = db.query(models.Vendor).filter(models.Vendor.id == entity_id).with_for_update().first()
            if not vendor:
                raise HTTPException(status_code=404, detail="Vendor not found")
            vendor.pending_balance = round2(vendor.pending_balance) - amount
            vendor.last_visit = tx_date
            party_balance = float(vendor.pending_balance)

            ft = models.FinancialTransaction(
                date=tx_date,
                account_type=payment_method,
                bank_account_id=bank_account_id if payment_method == "bank" else None,
                transaction_type="vendor_payment",
                amount=amount,
                notes=notes,
                description=f"Payment made to vendor {vendor.name}: {notes}".strip(),
                customer_id=None,
                vendor_id=vendor.id
            )
        else:  # entity_type == "customer"
            customer = db.query(models.Customer).filter(models.Customer.id == entity_id).with_for_update().first()
            if not customer:
                raise HTTPException(status_code=404, detail="Customer not found")
            customer.pending_balance = round2(customer.pending_balance) + amount
            customer.last_visit = tx_date
            party_balance = float(customer.pending_balance)

            ft = models.FinancialTransaction(
                date=tx_date,
                account_type=payment_method,
                bank_account_id=bank_account_id if payment_method == "bank" else None,
                transaction_type="vendor_payment",
                amount=amount,
                notes=notes,
                description=f"Payment made to customer {customer.name}: {notes}".strip(),
                customer_id=customer.id,
                vendor_id=None
            )

        db.add(ft)
        db.commit()
        db.refresh(ft)
        return {
            "success": True,
            "id": ft.id,
            "date": ft.date.isoformat(),
            "message": f"Payment made to {entity_type}",
            "pendingBalance": party_balance,
            "entry": serialize_payment_history_entry(ft, db)
        }

@router.put("/finance/payments/{payment_id}")
@router.patch("/finance/payments/{payment_id}")
def update_payment(payment_id: int, data: Dict[str, Any], db: Session = Depends(get_db)):
    tx = db.query(models.FinancialTransaction).filter(models.FinancialTransaction.id == payment_id).with_for_update().first()
    if not tx:
        raise HTTPException(status_code=404, detail="Payment record not found")

    new_entity_type = data.get("entityType") or data.get("entity_type")
    if not new_entity_type:
        new_entity_type = "customer" if tx.customer_id else ("vendor" if tx.vendor_id else ("customer" if tx.transaction_type == "customer_receipt" else "vendor"))

    new_entity_id = data.get("entityId") or data.get("entity_id") or data.get("id")
    if not new_entity_id:
        new_entity_id = tx.customer_id if new_entity_type == "customer" else tx.vendor_id

    try:
        new_amount = round2(Decimal(str(data.get("amount", tx.amount))))
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid payment amount")

    if new_amount <= 0:
        raise HTTPException(status_code=400, detail="Payment amount must be greater than zero")

    new_payment_method = data.get("paymentMethod") or data.get("payment_method") or tx.account_type or "cash"
    new_bank_account_id = data.get("bankAccountId") or data.get("bank_account_id")
    notes = data.get("notes") or ""
    payment_date = data.get("paymentDate") or data.get("date")

    old_amount = round2(tx.amount)
    old_account_type = tx.account_type
    old_bank_id = tx.bank_account_id

    if tx.transaction_type == "customer_receipt":
        # Mode: RECEIVE (Inflow)
        # Step A: Revert old party & cash/bank
        if tx.customer_id:
            old_customer = db.query(models.Customer).filter(models.Customer.id == tx.customer_id).with_for_update().first()
            if old_customer:
                old_customer.pending_balance = round2(old_customer.pending_balance) + old_amount
        elif tx.vendor_id:
            old_vendor = db.query(models.Vendor).filter(models.Vendor.id == tx.vendor_id).with_for_update().first()
            if old_vendor:
                old_vendor.pending_balance = round2(old_vendor.pending_balance) - old_amount

        # Pre-lock bank pair in ascending ID order to prevent AB-BA deadlocks
        if old_account_type == "bank" and old_bank_id and new_payment_method == "bank" and new_bank_account_id and old_bank_id != new_bank_account_id:
            old_bank, new_bank = lock_bank_pair_ordered(db, old_bank_id, new_bank_account_id)
            old_bank.balance = round2(old_bank.balance) - old_amount
        elif old_account_type == "bank" and old_bank_id:
            old_bank = db.query(models.BankAccount).filter(models.BankAccount.id == old_bank_id).with_for_update().first()
            if old_bank:
                old_bank.balance = round2(old_bank.balance) - old_amount
        else:
            cash = db.query(models.CashBalance).with_for_update().first()
            if cash:
                cash.balance = round2(cash.balance) - old_amount

        # Step B: Apply new party & cash/bank
        if new_entity_type == "customer":
            new_customer = db.query(models.Customer).filter(models.Customer.id == new_entity_id).with_for_update().first()
            if not new_customer:
                db.rollback()
                raise HTTPException(status_code=404, detail="Customer not found")
            new_customer.pending_balance = round2(new_customer.pending_balance) - new_amount
            party_pending = float(new_customer.pending_balance)
            tx.customer_id = new_customer.id
            tx.vendor_id = None
            entity_title = new_customer.name
        else:
            new_vendor = db.query(models.Vendor).filter(models.Vendor.id == new_entity_id).with_for_update().first()
            if not new_vendor:
                db.rollback()
                raise HTTPException(status_code=404, detail="Vendor not found")
            new_vendor.pending_balance = round2(new_vendor.pending_balance) + new_amount
            party_pending = float(new_vendor.pending_balance)
            tx.customer_id = None
            tx.vendor_id = new_vendor.id
            entity_title = new_vendor.name

        if new_payment_method == "bank":
            if not new_bank_account_id:
                db.rollback()
                raise HTTPException(status_code=400, detail="Bank account required for bank receipt")
            new_bank = db.query(models.BankAccount).filter(models.BankAccount.id == new_bank_account_id).with_for_update().first()
            if not new_bank:
                db.rollback()
                raise HTTPException(status_code=404, detail="Bank account not found")
            new_bank.balance = round2(new_bank.balance) + new_amount
        else:
            cash = db.query(models.CashBalance).with_for_update().first()
            if not cash:
                cash = models.CashBalance(balance=0)
                db.add(cash)
                db.flush()
            cash.balance = round2(cash.balance) + new_amount

        tx.account_type = new_payment_method
        tx.bank_account_id = new_bank_account_id if new_payment_method == "bank" else None
        tx.amount = new_amount
        tx.notes = notes
        tx.description = f"Payment received from {entity_title}: {notes}".strip()
        if payment_date:
            try:
                tx.date = datetime.strptime(str(payment_date)[:10], "%Y-%m-%d").replace(
                    hour=tx.date.hour if tx.date else 12,
                    minute=tx.date.minute if tx.date else 0,
                    second=tx.date.second if tx.date else 0
                )
            except Exception:
                pass

        db.commit()
        db.refresh(tx)
        return {
            "success": True,
            "message": "Payment updated successfully",
            "id": tx.id,
            "pendingBalance": party_pending,
            "entry": serialize_payment_history_entry(tx, db)
        }

    elif tx.transaction_type == "vendor_payment":
        # Mode: PAYMENT (Outflow)
        # Step A: Revert old party & cash/bank
        if tx.vendor_id:
            old_vendor = db.query(models.Vendor).filter(models.Vendor.id == tx.vendor_id).with_for_update().first()
            if old_vendor:
                old_vendor.pending_balance = round2(old_vendor.pending_balance) + old_amount
        elif tx.customer_id:
            old_customer = db.query(models.Customer).filter(models.Customer.id == tx.customer_id).with_for_update().first()
            if old_customer:
                old_customer.pending_balance = round2(old_customer.pending_balance) - old_amount

        # Pre-lock bank pair in ascending ID order to prevent AB-BA deadlocks
        if old_account_type == "bank" and old_bank_id and new_payment_method == "bank" and new_bank_account_id and old_bank_id != new_bank_account_id:
            old_bank, new_bank = lock_bank_pair_ordered(db, old_bank_id, new_bank_account_id)
            old_bank.balance = round2(old_bank.balance) + old_amount
        elif old_account_type == "bank" and old_bank_id:
            old_bank = db.query(models.BankAccount).filter(models.BankAccount.id == old_bank_id).with_for_update().first()
            if old_bank:
                old_bank.balance = round2(old_bank.balance) + old_amount
        else:
            cash = db.query(models.CashBalance).with_for_update().first()
            if cash:
                cash.balance = round2(cash.balance) + old_amount

        # Step B: Apply new party & cash/bank
        if new_entity_type == "vendor":
            new_vendor = db.query(models.Vendor).filter(models.Vendor.id == new_entity_id).with_for_update().first()
            if not new_vendor:
                db.rollback()
                raise HTTPException(status_code=404, detail="Vendor not found")
            new_vendor.pending_balance = round2(new_vendor.pending_balance) - new_amount
            party_pending = float(new_vendor.pending_balance)
            tx.customer_id = None
            tx.vendor_id = new_vendor.id
            entity_title = new_vendor.name
        else:
            new_customer = db.query(models.Customer).filter(models.Customer.id == new_entity_id).with_for_update().first()
            if not new_customer:
                db.rollback()
                raise HTTPException(status_code=404, detail="Customer not found")
            new_customer.pending_balance = round2(new_customer.pending_balance) + new_amount
            party_pending = float(new_customer.pending_balance)
            tx.customer_id = new_customer.id
            tx.vendor_id = None
            entity_title = new_customer.name

        if new_payment_method == "bank":
            if not new_bank_account_id:
                db.rollback()
                raise HTTPException(status_code=400, detail="Bank account required for bank payment")
            new_bank = db.query(models.BankAccount).filter(models.BankAccount.id == new_bank_account_id).with_for_update().first()
            if not new_bank:
                db.rollback()
                raise HTTPException(status_code=404, detail="Bank account not found")
            new_bank.balance = round2(new_bank.balance) - new_amount
        else:
            cash = db.query(models.CashBalance).with_for_update().first()
            if not cash:
                cash = models.CashBalance(balance=0)
                db.add(cash)
                db.flush()
            cash.balance = round2(cash.balance) - new_amount

        tx.account_type = new_payment_method
        tx.bank_account_id = new_bank_account_id if new_payment_method == "bank" else None
        tx.amount = new_amount
        tx.notes = notes
        tx.description = f"Payment made to {entity_title}: {notes}".strip()
        if payment_date:
            try:
                tx.date = datetime.strptime(str(payment_date)[:10], "%Y-%m-%d").replace(
                    hour=tx.date.hour if tx.date else 12,
                    minute=tx.date.minute if tx.date else 0,
                    second=tx.date.second if tx.date else 0
                )
            except Exception:
                pass

        db.commit()
        db.refresh(tx)
        return {
            "success": True,
            "message": "Payment updated successfully",
            "id": tx.id,
            "pendingBalance": party_pending,
            "entry": serialize_payment_history_entry(tx, db)
        }

    else:
        raise HTTPException(status_code=400, detail=f"Cannot edit transaction of type {tx.transaction_type}")

@router.delete("/finance/payments/{payment_id}", dependencies=[Depends(require_admin)])
def delete_payment(
    payment_id: int,
    entityType: Optional[str] = Query(None),
    request: Request = None,
    current_user: models.AuthUser = Depends(require_admin),
    db: Session = Depends(get_db),
):
    from backend.api.people import calculate_actual_customer_balance, calculate_actual_vendor_balance
    from backend.security.audit import record_audit_log
    from backend.api.auth import get_client_ip

    tx = db.query(models.FinancialTransaction).filter(models.FinancialTransaction.id == payment_id).with_for_update().first()
    if not tx:
        raise HTTPException(status_code=404, detail="Payment record not found")

    amount = round2(tx.amount)
    affected_customer_id = tx.customer_id
    affected_vendor_id = tx.vendor_id

    if tx.transaction_type == "customer_receipt":
        # Inflow reversal: Cash/Bank decreases
        if tx.account_type == "bank" and tx.bank_account_id:
            bank = db.query(models.BankAccount).filter(models.BankAccount.id == tx.bank_account_id).with_for_update().first()
            if bank:
                bank.balance = round2(bank.balance) - amount
        else:
            cash = db.query(models.CashBalance).with_for_update().first()
            if cash:
                cash.balance = round2(cash.balance) - amount

    elif tx.transaction_type == "vendor_payment":
        # Outflow reversal: Cash/Bank increases
        if tx.account_type == "bank" and tx.bank_account_id:
            bank = db.query(models.BankAccount).filter(models.BankAccount.id == tx.bank_account_id).with_for_update().first()
            if bank:
                bank.balance = round2(bank.balance) + amount
        else:
            cash = db.query(models.CashBalance).with_for_update().first()
            if cash:
                cash.balance = round2(cash.balance) + amount
    else:
        raise HTTPException(status_code=400, detail=f"Cannot delete transaction of type {tx.transaction_type}")

    db.delete(tx)
    db.flush()

    # Recompute exact party balance from remaining records + opening_balance
    if affected_customer_id:
        customer = db.query(models.Customer).filter(models.Customer.id == affected_customer_id).with_for_update().first()
        if customer:
            customer.pending_balance = calculate_actual_customer_balance(customer.id, db)
    if affected_vendor_id:
        vendor = db.query(models.Vendor).filter(models.Vendor.id == affected_vendor_id).with_for_update().first()
        if vendor:
            vendor.pending_balance = calculate_actual_vendor_balance(vendor.id, db)

    record_audit_log(
        db=db,
        operation_type="DELETE",
        record_type="payment",
        record_id=payment_id,
        acting_user=current_user,
        financial_impact=float(amount),
        previous_state={"transaction_type": tx.transaction_type, "amount": float(amount), "account_type": tx.account_type},
        client_ip=get_client_ip(request) if request else None,
    )

    db.commit()
    return {"success": True, "message": "Payment deleted, related data cleared, and serial freed"}

def _batch_serialize_payment_history(records: List[models.FinancialTransaction], db: Session) -> List[Dict[str, Any]]:
    """Batch-loads Customer, Vendor, and BankAccount references in at most 3 IN queries (eliminates N+1)."""
    if not records:
        return []
    cust_ids = {r.customer_id for r in records if r.customer_id}
    vend_ids = {r.vendor_id for r in records if r.vendor_id}
    bank_ids = {r.bank_account_id for r in records if r.bank_account_id}

    customers_map = (
        {c.id: c for c in db.query(models.Customer).filter(models.Customer.id.in_(cust_ids)).all()}
        if cust_ids else {}
    )
    vendors_map = (
        {v.id: v for v in db.query(models.Vendor).filter(models.Vendor.id.in_(vend_ids)).all()}
        if vend_ids else {}
    )
    banks_map = (
        {b.id: b for b in db.query(models.BankAccount).filter(models.BankAccount.id.in_(bank_ids)).all()}
        if bank_ids else {}
    )

    return [
        serialize_payment_history_entry(r, db, customers_map=customers_map, vendors_map=vendors_map, banks_map=banks_map)
        for r in records
    ]


def _build_payment_history_query(
    db: Session,
    type_str: str,
    s_date: Optional[str],
    e_date: Optional[str],
    name: Optional[str],
):
    tx_type = "customer_receipt" if type_str == "received" else "vendor_payment"
    query = db.query(models.FinancialTransaction).filter(models.FinancialTransaction.transaction_type == tx_type)

    if s_date:
        try:
            start_val = datetime.strptime(str(s_date)[:10], "%Y-%m-%d").replace(hour=0, minute=0, second=0, microsecond=0)
            query = query.filter(models.FinancialTransaction.date >= start_val)
        except Exception:
            pass
    if e_date:
        try:
            end_val = datetime.strptime(str(e_date)[:10], "%Y-%m-%d").replace(hour=23, minute=59, second=59, microsecond=999999)
            query = query.filter(models.FinancialTransaction.date <= end_val)
        except Exception:
            pass

    name_term = (name or "").strip() if isinstance(name, str) else ""
    if name_term:
        like_pat = f"%{name_term}%"
        query = (
            query
            .outerjoin(models.Customer, models.FinancialTransaction.customer_id == models.Customer.id)
            .outerjoin(models.Vendor, models.FinancialTransaction.vendor_id == models.Vendor.id)
            .filter(
                or_(
                    models.Customer.name.ilike(like_pat),
                    models.Customer.phone.ilike(like_pat),
                    models.Vendor.name.ilike(like_pat),
                    models.Vendor.contact.ilike(like_pat),
                )
            )
        )
    return query


@router.get("/finance/payment-history")
def get_payment_history(
    type: str = Query("received"),  # "received" or "payment"
    start_date: Optional[str] = Query(None, alias="startDate"),
    end_date: Optional[str] = Query(None, alias="endDate"),
    startDate: Optional[str] = Query(None),
    endDate: Optional[str] = Query(None),
    name: Optional[str] = Query(None),
    db: Session = Depends(get_db)
):
    s_date = start_date or startDate
    e_date = end_date or endDate
    query = _build_payment_history_query(db, type, s_date, e_date, name)
    records = query.order_by(models.FinancialTransaction.date.desc(), models.FinancialTransaction.id.desc()).all()
    return _batch_serialize_payment_history(records, db)


@router.get("/finance/payment-history/paginated")
def get_payment_history_paginated(
    type: str = Query("received"),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    start_date: Optional[str] = Query(None, alias="startDate"),
    end_date: Optional[str] = Query(None, alias="endDate"),
    startDate: Optional[str] = Query(None),
    endDate: Optional[str] = Query(None),
    name: Optional[str] = Query(None),
    sort_by: str = Query("date"),
    sort_dir: str = Query("desc"),
    db: Session = Depends(get_db),
):
    s_date = start_date or startDate
    e_date = end_date or endDate
    base_query = _build_payment_history_query(db, type, s_date, e_date, name)

    agg = base_query.with_entities(
        func.count(models.FinancialTransaction.id),
        func.coalesce(func.sum(models.FinancialTransaction.amount), 0),
    ).one()
    total = int(agg[0] or 0)
    total_amount = float(agg[1] or 0)

    sort_col = models.FinancialTransaction.amount if sort_by == "amount" else models.FinancialTransaction.date
    order_expr = asc(sort_col) if sort_dir.lower() == "asc" else desc(sort_col)
    id_tiebreak = asc(models.FinancialTransaction.id) if sort_dir.lower() == "asc" else desc(models.FinancialTransaction.id)

    total_pages = max(1, (total + page_size - 1) // page_size)
    safe_page = min(page, total_pages)
    offset = (safe_page - 1) * page_size

    records = (
        base_query
        .order_by(order_expr, id_tiebreak)
        .offset(offset)
        .limit(page_size)
        .all()
    )

    return {
        "items": _batch_serialize_payment_history(records, db),
        "pagination": {
            "page": safe_page,
            "pageSize": page_size,
            "total": total,
            "totalPages": total_pages,
        },
        "summary": {
            "totalRecords": total,
            "totalAmount": total_amount,
        },
    }

