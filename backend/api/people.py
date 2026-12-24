from backend.api.auth import require_admin, require_current_user
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import or_, func, asc, desc
from sqlalchemy.orm import Session, joinedload, selectinload
from sqlalchemy.exc import IntegrityError
from typing import List, Dict, Any, Optional, Union
from decimal import Decimal, ROUND_HALF_UP
from datetime import datetime, date, timedelta

from backend.database import get_db
from backend.models import AuthUser, Customer, Vendor, PhoneBookEntry, Employee, Attendance, Salary, CashBalance, BankAccount, FinancialTransaction, Sale, SaleItem, SaleReturn, SaleReturnItem, Purchase, PurchaseItem, PurchaseReturn, PurchaseReturnItem, EmployeeSalaryHistory, PriceGroup
from backend.schemas import (
    Customer as CustomerSchema, CustomerCreate, CustomerUpdate,
    Vendor as VendorSchema, VendorCreate, VendorUpdate,
    PhoneBookEntry as PhoneBookEntrySchema, PhoneBookEntryCreate, PhoneBookEntryUpdate,
    Employee as EmployeeSchema, EmployeeCreate, EmployeeUpdate,
    Attendance as AttendanceSchema, AttendanceCreate, AttendanceUpdate,
    Salary as SalarySchema, SalaryCreate, SalaryUpdate,
    EmployeeSalaryHistory as EmployeeSalaryHistorySchema, EmployeeSalaryHistoryCreate
)

def round2(value):
    if value is None:
        return Decimal('0.00')
    return Decimal(str(value)).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)

def _to_naive_dt(dt: Optional[datetime]) -> datetime:
    if dt is None:
        return datetime.min
    if isinstance(dt, datetime) and dt.tzinfo is not None:
        return dt.replace(tzinfo=None)
    return dt

def handle_integrity_error(e: IntegrityError):
    err_str = str(e.orig).lower() if hasattr(e, 'orig') else str(e).lower()
    if "unique" in err_str:
        raise HTTPException(status_code=409, detail="An entry with this name already exists. Please use a unique name.")
    elif "foreign key" in err_str or "fkey" in err_str:
        raise HTTPException(status_code=400, detail="Referenced entity does not exist.")
    else:
        raise HTTPException(status_code=400, detail="Database integrity error.")

def calculate_customer_ledger_delta(cust_id: int, db: Session) -> Decimal:
    """
    Computes the net transaction delta (excluding opening_balance) for a customer.
    Sales: Debit = total, Credit = paid + discount
    Returns: Debit = refund_paid (if cash/bank), Credit = return_total
    Purchases from customer: Debit = paid + discount, Credit = total
    Purchase Returns to customer: Debit = return_total, Credit = refund_received (if cash/bank)
    Customer Receipts: Debit = 0, Credit = amount
    Customer Payments: Debit = amount, Credit = 0
    Customer Journals: Debit = amount (if debit), Credit = amount (if credit)
    """
    balance = Decimal('0.00')

    # Sales
    sales = db.query(Sale).filter(Sale.customer_id == cust_id).all()
    for s in sales:
        tot = round2(s.total_amount or 0)
        disc = round2(s.discount or 0)
        paid = round2(s.paid_amount or 0)
        balance += (tot - (paid + disc))

    # Sale Returns
    returns = db.query(SaleReturn).filter(
        or_(SaleReturn.customer_id == cust_id, SaleReturn.sale.has(Sale.customer_id == cust_id))
    ).all()
    for r in returns:
        amt = round2(r.total_amount or 0)
        c_paid = round2(getattr(r, "cash_paid", 0) or 0)
        b_paid = round2(getattr(r, "bank_paid", 0) or 0)
        ref_method = getattr(r, "refund_method", "credit") or "credit"
        if c_paid == 0 and b_paid == 0:
            if ref_method == "cash":
                c_paid = amt
            elif ref_method == "bank":
                b_paid = amt
        paid_out = c_paid + b_paid
        debit_val = paid_out
        credit_val = amt
        balance += (debit_val - credit_val)

    # Purchases from customer
    purchases = db.query(Purchase).filter(Purchase.customer_id == cust_id).all()
    for p in purchases:
        tot = round2(p.total_amount or 0)
        disc = round2(p.discount or 0)
        paid = round2(p.paid_amount or 0)
        balance += ((paid + disc) - tot)

    # Purchase Returns to customer
    purchase_returns = db.query(PurchaseReturn).filter(
        or_(PurchaseReturn.customer_id == cust_id, PurchaseReturn.purchase.has(Purchase.customer_id == cust_id))
    ).all()
    for pr in purchase_returns:
        amt = round2(pr.total_amount or 0)
        c_paid = round2(getattr(pr, "cash_paid", 0) or 0)
        b_paid = round2(getattr(pr, "bank_paid", 0) or 0)
        ref_method = getattr(pr, "refund_method", "credit") or "credit"
        if c_paid == 0 and b_paid == 0:
            if ref_method == "cash":
                c_paid = amt
            elif ref_method == "bank":
                b_paid = amt
        received = c_paid + b_paid
        debit_val = amt
        credit_val = received
        balance += (debit_val - credit_val)

    # Financial Transactions
    fts = db.query(FinancialTransaction).filter(
        FinancialTransaction.customer_id == cust_id,
        FinancialTransaction.transaction_type.in_(["customer_receipt", "vendor_payment", "customer_journal"])
    ).all()
    for ft in fts:
        amt = round2(ft.amount or 0)
        if ft.transaction_type == "customer_receipt":
            balance -= amt
        elif ft.transaction_type == "vendor_payment":
            balance += amt
        else: # customer_journal
            side = (getattr(ft, "entry_side", None) or "").strip().lower()
            if side in ("debit", "credit"):
                is_debit = side == "debit"
            else:
                is_debit = "DEBIT" in (ft.notes or "").upper() or "DEBIT" in (ft.description or "").upper()
            if is_debit:
                balance += amt
            else:
                balance -= amt

    return round2(balance)

def calculate_actual_customer_balance(cust_id: int, db: Session) -> Decimal:
    cust = db.query(Customer).filter(Customer.id == cust_id).first()
    opening = round2(getattr(cust, "opening_balance", 0) or 0) if cust else Decimal('0.00')
    return round2(opening + calculate_customer_ledger_delta(cust_id, db))

def calculate_vendor_ledger_delta(vend_id: int, db: Session) -> Decimal:
    """
    Computes the net transaction delta (excluding opening_balance) for a vendor (Payable perspective).
    Purchases: +(total - (paid + discount))
    Purchase Returns: -(return_total - refund_received)
    Sales to vendor: -(total - (paid + discount))
    Sale Returns from vendor: +(return_total - refund_paid)
    Vendor Payments (we paid vendor): -amount
    Vendor Receipts (vendor refunded us): +amount
    Vendor Journals: -amount (if debit journal / paid); +amount (if credit journal / received)
    """
    balance = Decimal('0.00')

    # Purchases
    purchases = db.query(Purchase).filter(Purchase.vendor_id == vend_id).all()
    for p in purchases:
        tot = round2(p.total_amount or 0)
        disc = round2(p.discount or 0)
        paid = round2(p.paid_amount or 0)
        balance += (tot - (paid + disc))

    # Purchase Returns
    returns = db.query(PurchaseReturn).filter(
        or_(PurchaseReturn.vendor_id == vend_id, PurchaseReturn.purchase.has(Purchase.vendor_id == vend_id))
    ).all()
    for pr in returns:
        amt = round2(pr.total_amount or 0)
        c_paid = round2(getattr(pr, "cash_paid", 0) or 0)
        b_paid = round2(getattr(pr, "bank_paid", 0) or 0)
        ref_method = getattr(pr, "refund_method", "credit") or "credit"
        if c_paid == 0 and b_paid == 0:
            if ref_method == "cash":
                c_paid = amt
            elif ref_method == "bank":
                b_paid = amt
        received = c_paid + b_paid
        debit_val = received
        credit_val = amt
        balance += (debit_val - credit_val)

    # Sales to vendor
    sales = db.query(Sale).filter(Sale.vendor_id == vend_id).all()
    for s in sales:
        tot = round2(s.total_amount or 0)
        disc = round2(s.discount or 0)
        paid = round2(s.paid_amount or 0)
        balance += ((paid + disc) - tot)

    # Sale Returns from vendor
    sale_returns = db.query(SaleReturn).filter(
        or_(SaleReturn.vendor_id == vend_id, SaleReturn.sale.has(Sale.vendor_id == vend_id))
    ).all()
    for r in sale_returns:
        amt = round2(r.total_amount or 0)
        c_paid = round2(getattr(r, "cash_paid", 0) or 0)
        b_paid = round2(getattr(r, "bank_paid", 0) or 0)
        ref_method = getattr(r, "refund_method", "credit") or "credit"
        if c_paid == 0 and b_paid == 0:
            if ref_method == "cash":
                c_paid = amt
            elif ref_method == "bank":
                b_paid = amt
        paid_out = c_paid + b_paid
        debit_val = amt
        credit_val = paid_out
        balance += (debit_val - credit_val)

    # Financial Transactions
    fts = db.query(FinancialTransaction).filter(
        FinancialTransaction.vendor_id == vend_id,
        FinancialTransaction.transaction_type.in_(["vendor_payment", "customer_receipt", "vendor_journal"])
    ).all()
    for ft in fts:
        amt = round2(ft.amount or 0)
        if ft.transaction_type == "vendor_payment":
            balance -= amt
        elif ft.transaction_type == "customer_receipt":
            balance += amt
        else: # vendor_journal
            side = (getattr(ft, "entry_side", None) or "").strip().lower()
            if side in ("debit", "credit"):
                is_debit = side == "debit"
            else:
                is_debit = "DEBIT" in (ft.notes or "").upper() or "DEBIT" in (ft.description or "").upper()
            if is_debit:
                # Debit decreases pending balance
                balance -= amt
            else:
                # Credit increases pending balance
                balance += amt

    return round2(balance)

def calculate_actual_vendor_balance(vend_id: int, db: Session) -> Decimal:
    v = db.query(Vendor).filter(Vendor.id == vend_id).first()
    opening = round2(getattr(v, "opening_balance", 0) or 0) if v else Decimal('0.00')
    return round2(opening + calculate_vendor_ledger_delta(vend_id, db))

def serialize_customer(cust: Customer, db: Optional[Session] = None) -> Dict[str, Any]:
    """Serializes Customer read-only (no N+1 queries or commits inside GET)."""
    return {
        "id": cust.id,
        "name": cust.name,
        "phone": cust.phone or "",
        "address": cust.address or "",
        "type": cust.type or "customer",
        "pendingBalance": float(cust.pending_balance or 0),
        "pending_balance": float(cust.pending_balance or 0),
        "priceGroupId": cust.price_group_id,
        "price_group_id": cust.price_group_id,
        "lastVisit": cust.last_visit.isoformat() if cust.last_visit else None,
        "last_visit": cust.last_visit.isoformat() if cust.last_visit else None,
        "isActive": cust.is_active,
        "is_active": cust.is_active,
    }

def serialize_vendor(v: Vendor, db: Optional[Session] = None) -> Dict[str, Any]:
    """Serializes Vendor read-only (no N+1 queries or commits inside GET)."""
    return {
        "id": v.id,
        "name": v.name,
        "contact": v.contact or "",
        "address": v.address or "",
        "distributorName": v.distributor_name or "",
        "distributor_name": v.distributor_name or "",
        "pendingBalance": float(v.pending_balance or 0),
        "pending_balance": float(v.pending_balance or 0),
        "lastVisit": v.last_visit.isoformat() if v.last_visit else None,
        "last_visit": v.last_visit.isoformat() if v.last_visit else None,
        "isActive": v.is_active,
        "is_active": v.is_active,
    }

def serialize_employee(emp: Employee) -> Dict[str, Any]:
    latest_eff = emp.salary_history[-1].effective_from if emp.salary_history else emp.joining_date
    return {
        "id": emp.id,
        "name": emp.name,
        "designation": emp.designation or "",
        "phone": emp.phone or "",
        "cnicNumber": emp.cnic_number or "",
        "cnic_number": emp.cnic_number or "",
        "profilePhoto": emp.profile_photo,
        "profile_photo": emp.profile_photo,
        "address": emp.address or "",
        "previousBalance": float(emp.previous_balance or 0),
        "previous_balance": float(emp.previous_balance or 0),
        "salary": float(emp.salary or 0),
        "salaryEffectiveDate": latest_eff.isoformat() if latest_eff else None,
        "salary_effective_date": latest_eff.isoformat() if latest_eff else None,
        "joiningDate": emp.joining_date.isoformat() if emp.joining_date else None,
        "joining_date": emp.joining_date.isoformat() if emp.joining_date else None,
        "relievingDate": emp.relieving_date.isoformat() if emp.relieving_date else None,
        "relieving_date": emp.relieving_date.isoformat() if emp.relieving_date else None,
        "status": emp.status or "active",
    }

def serialize_salary(sal: Salary) -> Dict[str, Any]:
    return {
        "id": sal.id,
        "employeeId": sal.employee_id,
        "employee_id": sal.employee_id,
        "month": sal.month,
        "amount": float(sal.amount or 0),
        "paymentMethod": sal.payment_method,
        "payment_method": sal.payment_method,
        "bankAccountId": sal.bank_account_id,
        "bank_account_id": sal.bank_account_id,
        "paymentDate": sal.payment_date.isoformat() if sal.payment_date else None,
        "payment_date": sal.payment_date.isoformat() if sal.payment_date else None,
        "notes": sal.notes or "",
        "status": sal.status or "paid",
    }

def serialize_salary_history(h: EmployeeSalaryHistory) -> Dict[str, Any]:
    return {
        "id": h.id,
        "employeeId": h.employee_id,
        "employee_id": h.employee_id,
        "salary": float(h.salary or 0),
        "effectiveFrom": h.effective_from.isoformat() if h.effective_from else None,
        "effective_from": h.effective_from.isoformat() if h.effective_from else None,
        "effectiveTo": h.effective_to.isoformat() if h.effective_to else None,
        "effective_to": h.effective_to.isoformat() if h.effective_to else None,
        "notes": h.notes or "",
        "createdAt": h.created_at.isoformat() if h.created_at else None,
    }

def get_daily_rate_for_date(att_date: date, salary_history_records: List[EmployeeSalaryHistory], fallback_salary: Decimal) -> Decimal:
    fallback = round2(fallback_salary)
    if not salary_history_records:
        return (fallback / Decimal("30")) if fallback > 0 else Decimal("0.00")

    for h in salary_history_records:
        if h.effective_from <= att_date:
            if h.effective_to is None or att_date <= h.effective_to:
                return round2(h.salary or 0) / Decimal("30")

    if att_date < salary_history_records[0].effective_from:
        return round2(salary_history_records[0].salary or 0) / Decimal("30")

    return round2(salary_history_records[-1].salary or fallback) / Decimal("30")

def serialize_attendance(att: Attendance) -> Dict[str, Any]:
    return {
        "id": att.id,
        "employeeId": att.employee_id,
        "employee_id": att.employee_id,
        "date": att.date.isoformat() if att.date else None,
        "status": att.status,
        "checkIn": att.check_in,
        "check_in": att.check_in,
        "checkOut": att.check_out,
        "check_out": att.check_out,
    }

router = APIRouter()

# --- Customers ---

@router.get("/customers")
def get_customers(search: Optional[str] = Query(None), db: Session = Depends(get_db)):
    query = db.query(Customer).filter(Customer.is_active == True)
    if search and isinstance(search, str):
        s = search.strip()
        if s:
            query = query.filter(
                or_(
                    Customer.name.ilike(f"%{s}%"),
                    Customer.phone.ilike(f"%{s}%")
                )
            )
    customers = query.order_by(Customer.name.asc()).all()
    return [serialize_customer(c, db=db) for c in customers]

def serialize_customer_summary(cust: Customer) -> Dict[str, Any]:
    """Slim camelCase serializer for paginated Customers table."""
    return {
        "id": cust.id,
        "name": cust.name,
        "phone": cust.phone or "",
        "address": cust.address or "",
        "type": cust.type or "customer",
        "pendingBalance": float(cust.pending_balance or 0),
        "priceGroupId": cust.price_group_id,
        "lastVisit": cust.last_visit.isoformat() if cust.last_visit else None,
        "isActive": cust.is_active,
    }


@router.get("/customers/paginated")
def get_customers_paginated(
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    search: Optional[str] = Query(None),
    sort_by: str = Query("name"),
    sort_dir: str = Query("asc"),
    db: Session = Depends(get_db),
):
    base_query = db.query(Customer).filter(Customer.is_active == True)
    s = (search or "").strip() if isinstance(search, str) else ""
    if s:
        base_query = base_query.filter(
            or_(
                Customer.name.ilike(f"%{s}%"),
                Customer.phone.ilike(f"%{s}%"),
            )
        )

    agg = base_query.with_entities(
        func.count(Customer.id),
        func.coalesce(func.sum(Customer.pending_balance), 0),
    ).one()
    total = int(agg[0] or 0)
    total_pending = float(agg[1] or 0)

    sort_map = {
        "name": Customer.name,
        "phone": Customer.phone,
        "pending_balance": Customer.pending_balance,
        "last_visit": Customer.last_visit,
    }
    sort_col = sort_map.get(sort_by, Customer.name)
    order_expr = desc(sort_col) if sort_dir.lower() == "desc" else asc(sort_col)

    total_pages = max(1, (total + page_size - 1) // page_size)
    safe_page = min(page, total_pages)
    offset = (safe_page - 1) * page_size

    rows = (
        base_query
        .order_by(order_expr, asc(Customer.id))
        .offset(offset)
        .limit(page_size)
        .all()
    )

    return {
        "items": [serialize_customer_summary(c) for c in rows],
        "pagination": {
            "page": safe_page,
            "pageSize": page_size,
            "total": total,
            "totalPages": total_pages,
        },
        "summary": {
            "totalRecords": total,
            "totalPendingBalance": total_pending,
        },
    }


@router.get("/customers/{id}")
def get_customer(id: int, db: Session = Depends(get_db)):
    db_customer = db.query(Customer).filter(Customer.id == id).first()
    if not db_customer:
        raise HTTPException(status_code=404, detail="Customer not found")
    return serialize_customer(db_customer, db=db)

def _ensure_default_price_group(pg_id: Optional[int], db: Session) -> None:
    if pg_id in (1, 2, 3, 4):
        existing = db.query(PriceGroup).filter(PriceGroup.id == pg_id).first()
        if not existing:
            db.add(PriceGroup(id=pg_id, name=f"Sale Price {pg_id}"))
            db.flush()

@router.post("/customers", status_code=201)
def create_customer(customer: CustomerCreate, db: Session = Depends(get_db)):
    data = customer.model_dump(exclude_unset=True)
    _ensure_default_price_group(data.get("price_group_id"), db)
    init_bal = round2(data.get("pending_balance") or 0)
    data["opening_balance"] = init_bal
    data["pending_balance"] = init_bal
    db_customer = Customer(**data)
    db.add(db_customer)
    try:
        db.commit()
        db.refresh(db_customer)
        return serialize_customer(db_customer)
    except IntegrityError as e:
        db.rollback()
        handle_integrity_error(e)

@router.put("/customers/{id}")
def update_customer(
    id: int,
    customer: CustomerUpdate,
    request: Request = None,
    current_user: AuthUser = Depends(require_current_user),
    db: Session = Depends(get_db),
):
    db_customer = db.query(Customer).filter(Customer.id == id).with_for_update().first()
    if not db_customer:
        raise HTTPException(status_code=404, detail="Customer not found")

    update_data = customer.model_dump(exclude_unset=True)
    _ensure_default_price_group(update_data.get("price_group_id"), db)
    if ("pending_balance" in update_data and update_data["pending_balance"] is not None) or ("opening_balance" in update_data and update_data["opening_balance"] is not None):
        target_pending = round2(update_data.get("pending_balance", db_customer.pending_balance or 0))
        old_pending = round2(db_customer.pending_balance or 0)
        if target_pending != old_pending or ("opening_balance" in update_data and round2(update_data["opening_balance"]) != round2(db_customer.opening_balance or 0)):
            from backend.models import AuthUserRole, AuthRole
            is_admin = db.query(AuthUserRole).join(AuthRole, AuthUserRole.role_id == AuthRole.id).filter(
                AuthUserRole.user_id == current_user.id, AuthRole.name == "admin"
            ).first()
            if not is_admin:
                raise HTTPException(status_code=403, detail="Only administrators can directly adjust customer balances.")
            from backend.security.audit import record_audit_log
            from backend.api.auth import get_client_ip
            tx_delta = calculate_customer_ledger_delta(db_customer.id, db)
            db_customer.opening_balance = round2(target_pending - tx_delta)
            update_data["pending_balance"] = target_pending
            record_audit_log(
                db=db,
                operation_type="BALANCE_ADJUST",
                record_type="customer",
                record_id=db_customer.id,
                acting_user=current_user,
                financial_impact=float(target_pending - old_pending),
                previous_state={"pending_balance": float(old_pending), "opening_balance": float(db_customer.opening_balance or 0)},
                client_ip=get_client_ip(request) if request else None,
            )

    for key, value in update_data.items():
        setattr(db_customer, key, value)
        
    try:
        db.commit()
        db.refresh(db_customer)
        return serialize_customer(db_customer, db=db)
    except IntegrityError as e:
        db.rollback()
        handle_integrity_error(e)

@router.delete("/customers/{id}", dependencies=[Depends(require_admin)])
def delete_customer(id: int, request: Request = None, db: Session = Depends(get_db)):
    from backend.security.audit import record_audit_log
    from backend.api.auth import get_current_user
    acting_user = get_current_user(request, db) if request else None

    db_customer = db.query(Customer).filter(Customer.id == id).first()
    if not db_customer:
        raise HTTPException(status_code=404, detail="Customer not found")
    
    # Check if customer has outstanding pending balance or sales references
    prev_state = serialize_customer(db_customer)
    has_sales = db.query(Sale).filter(Sale.customer_id == id).first()
    
    # Safe deactivation: preserve all sales and financial history
    db_customer.is_active = False
    
    # Record audit trail
    record_audit_log(
        db=db,
        operation_type="DEACTIVATE",
        record_type="customer",
        record_id=id,
        acting_user=acting_user,
        previous_state=prev_state,
        financial_impact=float(db_customer.pending_balance or 0),
        outcome="SUCCESS",
        reason="Admin deactivated customer record; historical statements and sales preserved",
        client_ip=request.client.host if request and request.client else None
    )
    db.commit()
    return {"ok": True, "message": "Customer soft-deleted"}

@router.post("/customers/{customer_id}/recalculate-balance")
def recalculate_customer_balance_endpoint(customer_id: int, db: Session = Depends(get_db)):
    cust = db.query(Customer).filter(Customer.id == customer_id).first()
    if not cust:
        raise HTTPException(status_code=404, detail="Customer not found")
    actual = calculate_actual_customer_balance(cust.id, db)
    cust.pending_balance = actual
    db.commit()
    db.refresh(cust)
    return {
        "success": True,
        "customerId": cust.id,
        "name": cust.name,
        "pendingBalance": float(cust.pending_balance)
    }

@router.post("/customers/reconcile-all-balances", dependencies=[Depends(require_admin)])
def reconcile_all_customers_balances_endpoint(db: Session = Depends(get_db)):
    customers = db.query(Customer).filter(Customer.is_active == True).all()
    updated = []
    for c in customers:
        actual = calculate_actual_customer_balance(c.id, db)
        if round2(c.pending_balance) != actual:
            old_b = float(c.pending_balance)
            c.pending_balance = actual
            updated.append({"id": c.id, "name": c.name, "oldBalance": old_b, "newBalance": float(actual)})
    db.commit()
    return {"success": True, "updatedCount": len(updated), "updated": updated}

@router.get("/customers/{customer_id}/statement")
def get_customer_statement(
    customer_id: int,
    start_date: Optional[str] = Query(None, alias="startDate"),
    end_date: Optional[str] = Query(None, alias="endDate"),
    db: Session = Depends(get_db)
):
    cust = db.query(Customer).filter(Customer.id == customer_id).first()
    if not cust:
        raise HTTPException(status_code=404, detail="Customer not found")

    bank_accounts = db.query(BankAccount).all()
    bank_accounts_map = {b.id: b.bank_name for b in bank_accounts}

    sales = (
        db.query(Sale)
        .options(
            joinedload(Sale.items).joinedload(SaleItem.item),
            joinedload(Sale.bank_account)
        )
        .filter(Sale.customer_id == customer_id)
        .order_by(Sale.date.asc(), Sale.id.asc())
        .all()
    )
    returns = (
        db.query(SaleReturn)
        .options(
            joinedload(SaleReturn.items).joinedload(SaleReturnItem.item),
            joinedload(SaleReturn.bank_account)
        )
        .filter(or_(SaleReturn.customer_id == customer_id, SaleReturn.sale.has(Sale.customer_id == customer_id)))
        .order_by(SaleReturn.date.asc(), SaleReturn.id.asc())
        .all()
    )
    purchases = (
        db.query(Purchase)
        .options(
            joinedload(Purchase.items).joinedload(PurchaseItem.item),
            joinedload(Purchase.bank_account)
        )
        .filter(Purchase.customer_id == customer_id)
        .order_by(Purchase.date.asc(), Purchase.id.asc())
        .all()
    )
    purchase_returns = (
        db.query(PurchaseReturn)
        .options(
            joinedload(PurchaseReturn.items).joinedload(PurchaseReturnItem.item),
            joinedload(PurchaseReturn.bank_account)
        )
        .filter(or_(PurchaseReturn.customer_id == customer_id, PurchaseReturn.purchase.has(Purchase.customer_id == customer_id)))
        .order_by(PurchaseReturn.date.asc(), PurchaseReturn.id.asc())
        .all()
    )
    fts = db.query(FinancialTransaction).filter(
        FinancialTransaction.customer_id == customer_id,
        FinancialTransaction.transaction_type.in_(["customer_receipt", "vendor_payment", "customer_journal"])
    ).order_by(FinancialTransaction.date.asc(), FinancialTransaction.id.asc()).all()

    all_events = []
    for s in sales:
        total = float(s.total_amount or 0)
        discount = float(s.discount or 0)
        total_paid = float(s.paid_amount or 0)
        bank_paid = float(s.bank_paid or 0)
        cash_paid = max(0.0, total_paid - bank_paid)
        paid = total_paid
        bank_name = s.bank_account.bank_name if s.bank_account else (bank_accounts_map.get(s.bank_account_id, "Bank") if s.bank_account_id else "Bank")

        payment_breakdown = None
        if cash_paid > 0 and bank_paid > 0:
            payment_breakdown = f"[Received: Cash Rs. {cash_paid:.2f} + Bank ({bank_name}) Rs. {bank_paid:.2f}]"
        elif cash_paid > 0:
            payment_breakdown = f"[Received via Cash: Rs. {cash_paid:.2f}]"
        elif bank_paid > 0:
            payment_breakdown = f"[Received via Bank ({bank_name}): Rs. {bank_paid:.2f}]"

        desc_header = f"Sale Invoice #{s.id}"
        if payment_breakdown:
            desc_header += f" {payment_breakdown}"
        desc_lines = [desc_header]
        item_details = []
        if s.items:
            for si in s.items:
                product_name = si.item.name if si.item and si.item.name else f"Item #{si.item_id}"
                u_price = float(si.rate or 0)
                qty = float(si.quantity or 0)
                tot_price = float(si.total or (u_price * qty))
                qty_str = f"{int(qty)}" if qty == int(qty) else f"{qty:.2f}"
                desc_lines.append(f"• {product_name}: Rs. {u_price:.2f} * {qty_str} = Rs. {tot_price:.2f}")
                item_details.append({
                    "itemId": si.item_id,
                    "productName": product_name,
                    "unitPrice": u_price,
                    "quantity": qty,
                    "totalPrice": tot_price,
                })
        if discount > 0:
            desc_lines.append(f"Discount: Rs. {discount:.2f}")

        description = "\n".join(desc_lines)

        all_events.append({
            "id": f"sale-{s.id}",
            "date": s.date.isoformat() if s.date else datetime.now().isoformat(),
            "raw_date": s.date or datetime.min,
            "receiptNumber": s.id,
            "type": "Sale",
            "description": description,
            "items": item_details,
            "billAmount": total,
            "discount": discount,
            "debit": total,
            "credit": paid + discount,
            "paidAmount": paid,
            "cashPaid": cash_paid,
            "bankPaid": bank_paid,
            "cash_paid": cash_paid,
            "bank_paid": bank_paid,
            "bankAccountId": s.bank_account_id if bank_paid > 0 else None,
            "bank_account_id": s.bank_account_id if bank_paid > 0 else None,
            "bankAccountName": bank_name if bank_paid > 0 else None,
            "bank_account_name": bank_name if bank_paid > 0 else None,
            "paymentBreakdown": payment_breakdown,
            "payment_breakdown": payment_breakdown,
            "isReturn": False
        })
    for r in returns:
        amt = float(r.total_amount or 0)
        c_paid = float(getattr(r, "cash_paid", 0) or 0)
        b_paid = float(getattr(r, "bank_paid", 0) or 0)
        ref_method = getattr(r, "refund_method", "credit") or "credit"

        if c_paid == 0 and b_paid == 0:
            if ref_method == "cash":
                c_paid = amt
            elif ref_method == "bank":
                b_paid = amt

        cash_paid = c_paid
        bank_paid = b_paid
        ref_text = f" (Ref #{r.sale_id})" if r.sale_id else ""
        bank_name = r.bank_account.bank_name if r.bank_account else (bank_accounts_map.get(r.bank_account_id, "Bank") if r.bank_account_id else "Bank")

        store_credit = max(0.0, amt - (cash_paid + bank_paid))
        parts = []
        if cash_paid > 0:
            parts.append(f"Cash Rs. {cash_paid:.2f}")
        if bank_paid > 0:
            parts.append(f"Bank ({bank_name}) Rs. {bank_paid:.2f}")
        if store_credit > 0:
            parts.append(f"Store Credit Rs. {store_credit:.2f}")
        payment_breakdown = f"[Refund: {' + '.join(parts)}]" if parts else f"[Store Credit: Rs. {amt:.2f}]"

        ref_method_label = "Split Refund" if (cash_paid > 0 and bank_paid > 0) else ("Cash Refund" if cash_paid > 0 and store_credit == 0 else ("Bank Refund" if bank_paid > 0 and store_credit == 0 else "Store Credit"))
        desc_header = f"Return #{r.id}{ref_text} - {ref_method_label} {payment_breakdown}"
        desc_lines = [desc_header]
        item_details = []
        if r.items:
            for ri in r.items:
                product_name = ri.item.name if ri.item and ri.item.name else f"Item #{ri.item_id}"
                u_price = float(ri.rate or 0)
                qty = float(ri.quantity or 0)
                tot_price = float(ri.total or (u_price * qty))
                qty_str = f"{int(qty)}" if qty == int(qty) else f"{qty:.2f}"
                desc_lines.append(f"• {product_name}: Rs. {u_price:.2f} * {qty_str} = Rs. {tot_price:.2f}")
                item_details.append({
                    "itemId": ri.item_id,
                    "productName": product_name,
                    "unitPrice": u_price,
                    "quantity": qty,
                    "totalPrice": tot_price,
                })
        if r.notes and r.notes not in ["Sale Return", "Return"]:
            desc_lines.append(f"Note: {r.notes}")

        description = "\n".join(desc_lines)
        credit_val = amt
        debit_val = cash_paid + bank_paid

        all_events.append({
            "id": f"return-{r.id}",
            "date": r.date.isoformat() if r.date else datetime.now().isoformat(),
            "raw_date": r.date or datetime.min,
            "receiptNumber": r.id,
            "type": "Sale Return",
            "description": description,
            "items": item_details,
            "debit": debit_val,
            "credit": credit_val,
            "paidAmount": amt,
            "cashPaid": cash_paid,
            "bankPaid": bank_paid,
            "cash_paid": cash_paid,
            "bank_paid": bank_paid,
            "bankAccountId": r.bank_account_id if bank_paid > 0 else None,
            "bank_account_id": r.bank_account_id if bank_paid > 0 else None,
            "bankAccountName": bank_name if bank_paid > 0 else None,
            "bank_account_name": bank_name if bank_paid > 0 else None,
            "paymentBreakdown": payment_breakdown,
            "payment_breakdown": payment_breakdown,
            "isReturn": True,
            "refundMethod": ref_method
        })
    for p in purchases:
        total = float(p.total_amount or 0)
        discount = float(p.discount or 0)
        total_paid = float(p.paid_amount or 0)
        bank_paid = float(p.bank_paid or 0)
        cash_paid = max(0.0, total_paid - bank_paid)
        paid = total_paid
        bank_name = p.bank_account.bank_name if p.bank_account else (bank_accounts_map.get(p.bank_account_id, "Bank") if p.bank_account_id else "Bank")

        payment_breakdown = None
        if cash_paid > 0 and bank_paid > 0:
            payment_breakdown = f"[Paid: Cash Rs. {cash_paid:.2f} + Bank ({bank_name}) Rs. {bank_paid:.2f}]"
        elif cash_paid > 0:
            payment_breakdown = f"[Paid via Cash: Rs. {cash_paid:.2f}]"
        elif bank_paid > 0:
            payment_breakdown = f"[Paid via Bank ({bank_name}): Rs. {bank_paid:.2f}]"

        desc_header = f"Purchase #{p.id}"
        if payment_breakdown:
            desc_header += f" {payment_breakdown}"
        desc_lines = [desc_header]
        item_details = []
        if p.items:
            for pi in p.items:
                product_name = pi.item.name if pi.item and pi.item.name else f"Item #{pi.item_id}"
                cost = float(pi.cost or 0)
                qty = float(pi.quantity or 0)
                tot = float(pi.total or (cost * qty))
                qty_str = f"{int(qty)}" if qty == int(qty) else f"{qty:.2f}"
                desc_lines.append(f"• {product_name}: Rs. {cost:.2f} * {qty_str} = Rs. {tot:.2f}")
                item_details.append({
                    "itemId": pi.item_id,
                    "productName": product_name,
                    "unitPrice": cost,
                    "quantity": qty,
                    "totalPrice": tot,
                })
        if discount > 0:
            desc_lines.append(f"Discount: Rs. {discount:.2f}")
        if p.notes:
            desc_lines.append(f"Note: {p.notes}")

        description = "\n".join(desc_lines)

        # In Customer Statement (Receivables perspective):
        # Customer supplied goods to us worth total -> credits customer account (reduces receivable)
        # We paid customer paid -> debits customer account
        # Net change = debit - credit = paid - (total - discount)
        all_events.append({
            "id": f"purchase-{p.id}",
            "date": p.date.isoformat() if p.date else datetime.now().isoformat(),
            "raw_date": p.date or datetime.min,
            "receiptNumber": p.id,
            "type": "Purchase",
            "description": description,
            "items": item_details,
            "billAmount": total,
            "discount": discount,
            "debit": paid + discount,
            "credit": total,
            "paidAmount": paid,
            "cashPaid": cash_paid,
            "bankPaid": bank_paid,
            "cash_paid": cash_paid,
            "bank_paid": bank_paid,
            "bankAccountId": p.bank_account_id if bank_paid > 0 else None,
            "bank_account_id": p.bank_account_id if bank_paid > 0 else None,
            "bankAccountName": bank_name if bank_paid > 0 else None,
            "bank_account_name": bank_name if bank_paid > 0 else None,
            "paymentBreakdown": payment_breakdown,
            "payment_breakdown": payment_breakdown,
            "isReturn": False
        })
    for pr in purchase_returns:
        amt = float(pr.total_amount or 0)
        c_paid = float(getattr(pr, "cash_paid", 0) or 0)
        b_paid = float(getattr(pr, "bank_paid", 0) or 0)
        ref_method = getattr(pr, "refund_method", "credit") or "credit"

        if c_paid == 0 and b_paid == 0:
            if ref_method == "cash":
                c_paid = amt
            elif ref_method == "bank":
                b_paid = amt

        cash_paid = c_paid
        bank_paid = b_paid
        ref_text = f" (Ref #{pr.purchase_id})" if pr.purchase_id else ""
        bank_name = pr.bank_account.bank_name if pr.bank_account else (bank_accounts_map.get(pr.bank_account_id, "Bank") if pr.bank_account_id else "Bank")

        cust_credit = max(0.0, amt - (cash_paid + bank_paid))
        parts = []
        if cash_paid > 0:
            parts.append(f"Cash Rs. {cash_paid:.2f}")
        if bank_paid > 0:
            parts.append(f"Bank ({bank_name}) Rs. {bank_paid:.2f}")
        if cust_credit > 0:
            parts.append(f"Customer Credit Rs. {cust_credit:.2f}")
        payment_breakdown = f"[Settlement: {' + '.join(parts)}]" if parts else f"[Customer Credit: Rs. {amt:.2f}]"

        ref_method_label = "Split Refund" if (cash_paid > 0 and bank_paid > 0) else ("Cash Received" if cash_paid > 0 and cust_credit == 0 else ("Bank Transfer" if bank_paid > 0 and cust_credit == 0 else "Customer Credit"))
        desc_header = f"Purchase Return #{pr.id}{ref_text} - {ref_method_label} {payment_breakdown}"
        desc_lines = [desc_header]
        item_details = []
        if pr.items:
            for pri in pr.items:
                product_name = pri.item.name if pri.item and pri.item.name else f"Item #{pri.item_id}"
                cost = float(pri.cost or 0)
                qty = float(pri.quantity or 0)
                tot = float(pri.total or (cost * qty))
                qty_str = f"{int(qty)}" if qty == int(qty) else f"{qty:.2f}"
                desc_lines.append(f"• {product_name}: Rs. {cost:.2f} * {qty_str} = Rs. {tot:.2f}")
                item_details.append({
                    "itemId": pri.item_id,
                    "productName": product_name,
                    "unitPrice": cost,
                    "quantity": qty,
                    "totalPrice": tot,
                })
        if pr.notes:
            desc_lines.append(f"Note: {pr.notes}")

        description = "\n".join(desc_lines)
        debit_val = amt
        credit_val = cash_paid + bank_paid

        all_events.append({
            "id": f"pr-{pr.id}",
            "date": pr.date.isoformat() if pr.date else datetime.now().isoformat(),
            "raw_date": pr.date or datetime.min,
            "receiptNumber": pr.id,
            "type": "Purchase Return",
            "description": description,
            "items": item_details,
            "debit": debit_val,
            "credit": credit_val,
            "paidAmount": amt,
            "cashPaid": cash_paid,
            "bankPaid": bank_paid,
            "cash_paid": cash_paid,
            "bank_paid": bank_paid,
            "bankAccountId": pr.bank_account_id if bank_paid > 0 else None,
            "bank_account_id": pr.bank_account_id if bank_paid > 0 else None,
            "bankAccountName": bank_name if bank_paid > 0 else None,
            "bank_account_name": bank_name if bank_paid > 0 else None,
            "paymentBreakdown": payment_breakdown,
            "payment_breakdown": payment_breakdown,
            "isReturn": True,
            "refundMethod": ref_method
        })
    for ft in fts:
        amt = float(ft.amount or 0)
        bank_name = bank_accounts_map.get(ft.bank_account_id, "Bank") if ft.bank_account_id else "Bank"
        cash_paid = 0.0
        bank_paid = 0.0
        payment_breakdown = None

        if ft.transaction_type == "customer_receipt":
            debit = 0.0
            credit = amt
            tx_type = "Customer Receipt"
            if ft.account_type == "bank":
                bank_paid = amt
                payment_breakdown = f"[Received via Bank ({bank_name}): Rs. {bank_paid:.2f}]"
            else:
                cash_paid = amt
                payment_breakdown = f"[Received via Cash: Rs. {cash_paid:.2f}]"

            desc = f"Payment Received #{ft.reference_id or ft.id}"
            if ft.description and not ft.description.lower().startswith("payment received"):
                desc += f" - {ft.description}"
            desc += f" {payment_breakdown}"
            if ft.notes and ft.notes.strip():
                desc += f" ({ft.notes.strip()})"
        elif ft.transaction_type == "vendor_payment":
            # Outflow paid to customer (e.g. customer refund / payout) -> Debit = amt, Credit = 0 (increases receivable/reduces advance)
            debit = amt
            credit = 0.0
            tx_type = "Customer Payment"
            if ft.account_type == "bank":
                bank_paid = amt
                payment_breakdown = f"[Paid via Bank ({bank_name}): Rs. {bank_paid:.2f}]"
            else:
                cash_paid = amt
                payment_breakdown = f"[Paid via Cash: Rs. {cash_paid:.2f}]"

            desc = f"Payment Made #{ft.reference_id or ft.id}"
            if ft.description and not ft.description.lower().startswith("payment made"):
                desc += f" - {ft.description}"
            desc += f" {payment_breakdown}"
            if ft.notes and ft.notes.strip():
                desc += f" ({ft.notes.strip()})"
        else:  # customer_journal
            is_debit = "DEBIT" in (ft.notes or "").upper() or "DEBIT" in (ft.description or "").upper()
            if is_debit:
                debit = amt
                credit = 0.0
                tx_type = "Journal Debit"
                action_word = "Paid"
            else:
                debit = 0.0
                credit = amt
                tx_type = "Journal Credit"
                action_word = "Received"

            if ft.account_type == "bank":
                bank_paid = amt
                payment_breakdown = f"[{action_word} via Bank ({bank_name}): Rs. {bank_paid:.2f}]"
            elif ft.account_type == "cash":
                cash_paid = amt
                payment_breakdown = f"[{action_word} via Cash: Rs. {cash_paid:.2f}]"

            desc = ft.description or f"Journal Entry ({'Debit' if is_debit else 'Credit'})"
            if payment_breakdown and payment_breakdown not in desc:
                desc += f" {payment_breakdown}"
            if ft.notes and ft.notes.strip() and ft.notes.strip() not in desc:
                desc += f" ({ft.notes.strip()})"

        all_events.append({
            "id": f"ft-{ft.id}",
            "date": ft.date.isoformat() if ft.date else datetime.now().isoformat(),
            "raw_date": ft.date or datetime.min,
            "receiptNumber": ft.reference_id or ft.id,
            "type": tx_type,
            "description": desc,
            "debit": debit,
            "credit": credit,
            "paidAmount": credit,
            "cashPaid": cash_paid,
            "bankPaid": bank_paid,
            "cash_paid": cash_paid,
            "bank_paid": bank_paid,
            "bankAccountId": ft.bank_account_id if bank_paid > 0 else None,
            "bank_account_id": ft.bank_account_id if bank_paid > 0 else None,
            "bankAccountName": bank_name if bank_paid > 0 else None,
            "bank_account_name": bank_name if bank_paid > 0 else None,
            "paymentBreakdown": payment_breakdown,
            "payment_breakdown": payment_breakdown,
            "isReturn": False
        })

    all_events.sort(key=lambda x: (_to_naive_dt(x["raw_date"]), x["id"]))

    start_dt = None
    if isinstance(start_date, str) and start_date.strip():
        try:
            start_dt = datetime.strptime(start_date.strip(), "%Y-%m-%d")
        except ValueError:
            pass
    end_dt = None
    if isinstance(end_date, str) and end_date.strip():
        try:
            end_dt = datetime.strptime(end_date.strip(), "%Y-%m-%d").replace(hour=23, minute=59, second=59)
        except ValueError:
            pass

    opening_balance = round2(getattr(cust, "opening_balance", 0) or 0)
    current_balance = opening_balance
    filtered_txs = []

    # First pass: calculate opening balance from customer base opening_balance + all events prior to start_dt
    for tx in all_events:
        tx_dt = _to_naive_dt(tx["raw_date"])
        debit_d = round2(tx["debit"])
        credit_d = round2(tx["credit"])
        net_d = debit_d - credit_d
        if start_dt and tx_dt < start_dt:
            opening_balance += net_d

    # Second pass: calculate running balance starting from opening balance for period transactions
    current_balance = opening_balance
    for tx in all_events:
        tx_dt = _to_naive_dt(tx["raw_date"])
        if start_dt and tx_dt < start_dt:
            continue
        if end_dt and tx_dt > end_dt:
            continue

        debit_d = round2(tx["debit"])
        credit_d = round2(tx["credit"])
        net_d = debit_d - credit_d
        current_balance += net_d
        tx_balance = float(current_balance)

        filtered_txs.append({
            "id": tx["id"],
            "date": tx["date"],
            "receiptNumber": tx["receiptNumber"],
            "type": tx["type"],
            "description": tx["description"],
            "items": tx.get("items", []),
            "billAmount": float(round2(tx.get("billAmount", tx["debit"]))),
            "discount": float(round2(tx.get("discount", 0.0))),
            "debit": float(debit_d),
            "credit": float(credit_d),
            "paidAmount": float(round2(tx["paidAmount"])),
            "cashPaid": float(round2(tx.get("cashPaid", 0.0))),
            "bankPaid": float(round2(tx.get("bankPaid", 0.0))),
            "cash_paid": float(round2(tx.get("cash_paid", 0.0))),
            "bank_paid": float(round2(tx.get("bank_paid", 0.0))),
            "bankAccountId": tx.get("bankAccountId"),
            "bank_account_id": tx.get("bank_account_id"),
            "bankAccountName": tx.get("bankAccountName"),
            "bank_account_name": tx.get("bank_account_name"),
            "paymentBreakdown": tx.get("paymentBreakdown"),
            "payment_breakdown": tx.get("payment_breakdown"),
            "balance": tx_balance,
            "isReturn": tx["isReturn"],
            "refundMethod": tx.get("refundMethod"),
        })

    closing_balance = float(current_balance)

    return {
        "customer": serialize_customer(cust),
        "openingBalance": float(opening_balance),
        "previousBalance": float(opening_balance),
        "closingBalance": closing_balance,
        "transactions": filtered_txs
    }

@router.post("/customers/{customer_id}/journal", status_code=201)
def create_customer_journal(
    customer_id: int,
    data: Dict[str, Any],
    db: Session = Depends(get_db)
):
    cust = db.query(Customer).filter(Customer.id == customer_id, Customer.is_active == True).with_for_update().first()
    if not cust:
        raise HTTPException(status_code=404, detail="Customer not found")

    entry_type = (data.get("entryType") or data.get("entry_type") or "").strip().lower()
    if entry_type not in ["debit", "credit"]:
        raise HTTPException(status_code=400, detail="Entry type must be 'debit' or 'credit'")

    try:
        amount = round2(Decimal(str(data.get("amount", 0))))
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid amount")

    if amount <= 0:
        raise HTTPException(status_code=400, detail="Amount must be greater than zero")

    date_val = data.get("date") or data.get("transactionDate")
    tx_date = datetime.now()
    if date_val:
        try:
            tx_date = datetime.strptime(str(date_val)[:10], "%Y-%m-%d").replace(
                hour=datetime.now().hour, minute=datetime.now().minute, second=datetime.now().second
            )
        except Exception:
            tx_date = datetime.now()

    description = str(data.get("description") or data.get("notes") or "").strip()
    reference = str(data.get("reference") or data.get("referenceNumber") or "").strip()
    payment_method = str(data.get("paymentMethod") or data.get("offsetAccount") or "none").strip().lower()
    bank_account_id = data.get("bankAccountId") or data.get("bank_account_id")

    # Update Customer Pending Balance:
    # Debit customer: increases pending balance (+ receivable)
    # Credit customer: decreases pending balance (- receivable)
    if entry_type == "debit":
        cust.pending_balance = round2(cust.pending_balance) + amount
        if payment_method == "cash":
            cash = db.query(CashBalance).with_for_update().first()
            if not cash:
                cash = CashBalance(balance=0)
                db.add(cash)
                db.flush()
            cash.balance = round2(cash.balance) - amount
        elif payment_method == "bank":
            if not bank_account_id:
                raise HTTPException(status_code=400, detail="Bank account is required when offset account is Bank")
            bank = db.query(BankAccount).filter(BankAccount.id == bank_account_id).with_for_update().first()
            if not bank:
                raise HTTPException(status_code=404, detail="Bank account not found")
            bank.balance = round2(bank.balance) - amount
    else:  # credit
        cust.pending_balance = round2(cust.pending_balance) - amount
        if payment_method == "cash":
            cash = db.query(CashBalance).with_for_update().first()
            if not cash:
                cash = CashBalance(balance=0)
                db.add(cash)
                db.flush()
            cash.balance = round2(cash.balance) + amount
        elif payment_method == "bank":
            if not bank_account_id:
                raise HTTPException(status_code=400, detail="Bank account is required when offset account is Bank")
            bank = db.query(BankAccount).filter(BankAccount.id == bank_account_id).with_for_update().first()
            if not bank:
                raise HTTPException(status_code=404, detail="Bank account not found")
            bank.balance = round2(bank.balance) + amount

    ref_id = int(reference) if (reference and reference.isdigit()) else None
    ref_note = f" (Ref: {reference})" if reference else ""

    cust.last_visit = tx_date

    ft = FinancialTransaction(
        date=tx_date,
        account_type=payment_method if payment_method in ["cash", "bank"] else "journal",
        bank_account_id=bank_account_id if payment_method == "bank" else None,
        transaction_type="customer_journal",
        amount=amount,
        notes=f"{entry_type.upper()}: {description}{ref_note}".strip(),
        description=f"Journal {entry_type.upper()} - {cust.name}: {description}{ref_note}".strip(),
        reference_id=ref_id,
        reference_type="journal",
        customer_id=cust.id
    )
    db.add(ft)
    db.commit()
    db.refresh(ft)
    db.refresh(cust)

    return {
        "success": True,
        "id": ft.id,
        "customerId": cust.id,
        "entryType": entry_type,
        "amount": float(amount),
        "pendingBalance": float(cust.pending_balance),
        "message": f"Customer journal {entry_type} entry recorded successfully"
    }


# --- Vendors ---

@router.get("/vendors")
def get_vendors(search: Optional[str] = Query(None), db: Session = Depends(get_db)):
    query = db.query(Vendor).filter(Vendor.is_active == True)
    if search and isinstance(search, str):
        s = search.strip()
        if s:
            query = query.filter(
                or_(
                    Vendor.name.ilike(f"%{s}%"),
                    Vendor.contact.ilike(f"%{s}%"),
                    Vendor.distributor_name.ilike(f"%{s}%")
                )
            )
    vendors = query.order_by(Vendor.name.asc()).all()
    return [serialize_vendor(v, db=db) for v in vendors]

def serialize_vendor_summary(v: Vendor) -> Dict[str, Any]:
    """Slim camelCase serializer for paginated Vendors table."""
    return {
        "id": v.id,
        "name": v.name,
        "contact": v.contact or "",
        "address": v.address or "",
        "distributorName": v.distributor_name or "",
        "pendingBalance": float(v.pending_balance or 0),
        "lastVisit": v.last_visit.isoformat() if v.last_visit else None,
        "isActive": v.is_active,
    }


@router.get("/vendors/paginated")
def get_vendors_paginated(
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    search: Optional[str] = Query(None),
    sort_by: str = Query("name"),
    sort_dir: str = Query("asc"),
    db: Session = Depends(get_db),
):
    base_query = db.query(Vendor).filter(Vendor.is_active == True)
    s = (search or "").strip() if isinstance(search, str) else ""
    if s:
        base_query = base_query.filter(
            or_(
                Vendor.name.ilike(f"%{s}%"),
                Vendor.contact.ilike(f"%{s}%"),
                Vendor.distributor_name.ilike(f"%{s}%"),
            )
        )

    agg = base_query.with_entities(
        func.count(Vendor.id),
        func.coalesce(func.sum(Vendor.pending_balance), 0),
    ).one()
    total = int(agg[0] or 0)
    total_pending = float(agg[1] or 0)

    sort_map = {
        "name": Vendor.name,
        "contact": Vendor.contact,
        "distributor_name": Vendor.distributor_name,
        "pending_balance": Vendor.pending_balance,
        "last_visit": Vendor.last_visit,
    }
    sort_col = sort_map.get(sort_by, Vendor.name)
    order_expr = desc(sort_col) if sort_dir.lower() == "desc" else asc(sort_col)

    total_pages = max(1, (total + page_size - 1) // page_size)
    safe_page = min(page, total_pages)
    offset = (safe_page - 1) * page_size

    rows = (
        base_query
        .order_by(order_expr, asc(Vendor.id))
        .offset(offset)
        .limit(page_size)
        .all()
    )

    return {
        "items": [serialize_vendor_summary(v) for v in rows],
        "pagination": {
            "page": safe_page,
            "pageSize": page_size,
            "total": total,
            "totalPages": total_pages,
        },
        "summary": {
            "totalRecords": total,
            "totalPendingBalance": total_pending,
        },
    }


@router.get("/vendors/{id}")
def get_vendor(id: int, db: Session = Depends(get_db)):
    db_vendor = db.query(Vendor).filter(Vendor.id == id).first()
    if not db_vendor:
        raise HTTPException(status_code=404, detail="Vendor not found")
    return serialize_vendor(db_vendor, db=db)

@router.post("/vendors", status_code=201)
def create_vendor(vendor: VendorCreate, db: Session = Depends(get_db)):
    data = vendor.model_dump(exclude_unset=True)
    init_bal = round2(data.get("pending_balance") or 0)
    data["opening_balance"] = init_bal
    data["pending_balance"] = init_bal
    db_vendor = Vendor(**data)
    db.add(db_vendor)
    try:
        db.commit()
        db.refresh(db_vendor)
        return serialize_vendor(db_vendor)
    except IntegrityError as e:
        db.rollback()
        handle_integrity_error(e)

@router.put("/vendors/{id}")
def update_vendor(
    id: int,
    vendor: VendorUpdate,
    request: Request = None,
    current_user: AuthUser = Depends(require_current_user),
    db: Session = Depends(get_db),
):
    db_vendor = db.query(Vendor).filter(Vendor.id == id).with_for_update().first()
    if not db_vendor:
        raise HTTPException(status_code=404, detail="Vendor not found")

    update_data = vendor.model_dump(exclude_unset=True)
    if ("pending_balance" in update_data and update_data["pending_balance"] is not None) or ("opening_balance" in update_data and update_data["opening_balance"] is not None):
        target_pending = round2(update_data.get("pending_balance", db_vendor.pending_balance or 0))
        old_pending = round2(db_vendor.pending_balance or 0)
        if target_pending != old_pending or ("opening_balance" in update_data and round2(update_data["opening_balance"]) != round2(db_vendor.opening_balance or 0)):
            from backend.models import AuthUserRole, AuthRole
            is_admin = db.query(AuthUserRole).join(AuthRole, AuthUserRole.role_id == AuthRole.id).filter(
                AuthUserRole.user_id == current_user.id, AuthRole.name == "admin"
            ).first()
            if not is_admin:
                raise HTTPException(status_code=403, detail="Only administrators can directly adjust vendor balances.")
            from backend.security.audit import record_audit_log
            from backend.api.auth import get_client_ip
            tx_delta = calculate_vendor_ledger_delta(db_vendor.id, db)
            db_vendor.opening_balance = round2(target_pending - tx_delta)
            update_data["pending_balance"] = target_pending
            record_audit_log(
                db=db,
                operation_type="BALANCE_ADJUST",
                record_type="vendor",
                record_id=db_vendor.id,
                acting_user=current_user,
                financial_impact=float(target_pending - old_pending),
                previous_state={"pending_balance": float(old_pending), "opening_balance": float(db_vendor.opening_balance or 0)},
                client_ip=get_client_ip(request) if request else None,
            )

    for key, value in update_data.items():
        setattr(db_vendor, key, value)
        
    try:
        db.commit()
        db.refresh(db_vendor)
        return serialize_vendor(db_vendor, db=db)
    except IntegrityError as e:
        db.rollback()
        handle_integrity_error(e)

@router.delete("/vendors/{id}", dependencies=[Depends(require_admin)])
def delete_vendor(id: int, request: Request = None, db: Session = Depends(get_db)):
    from backend.security.audit import record_audit_log
    from backend.api.auth import get_current_user
    acting_user = get_current_user(request, db) if request else None

    db_vendor = db.query(Vendor).filter(Vendor.id == id).first()
    if not db_vendor:
        raise HTTPException(status_code=404, detail="Vendor not found")
    
    prev_state = serialize_vendor(db_vendor)
    db_vendor.is_active = False

    record_audit_log(
        db=db,
        operation_type="DEACTIVATE",
        record_type="vendor",
        record_id=id,
        acting_user=acting_user,
        previous_state=prev_state,
        financial_impact=float(db_vendor.pending_balance or 0),
        outcome="SUCCESS",
        reason="Admin deactivated vendor record; historical statements and purchases preserved",
        client_ip=request.client.host if request and request.client else None
    )
    db.commit()
    return {"ok": True, "message": "Vendor soft-deleted"}

@router.post("/vendors/{vendor_id}/recalculate-balance")
def recalculate_vendor_balance_endpoint(vendor_id: int, db: Session = Depends(get_db)):
    v = db.query(Vendor).filter(Vendor.id == vendor_id).first()
    if not v:
        raise HTTPException(status_code=404, detail="Vendor not found")
    actual = calculate_actual_vendor_balance(v.id, db)
    v.pending_balance = actual
    db.commit()
    db.refresh(v)
    return {
        "success": True,
        "vendorId": v.id,
        "name": v.name,
        "pendingBalance": float(v.pending_balance)
    }

@router.post("/vendors/reconcile-all-balances", dependencies=[Depends(require_admin)])
def reconcile_all_vendors_balances_endpoint(db: Session = Depends(get_db)):
    vendors = db.query(Vendor).filter(Vendor.is_active == True).all()
    updated = []
    for v in vendors:
        actual = calculate_actual_vendor_balance(v.id, db)
        if round2(v.pending_balance) != actual:
            old_b = float(v.pending_balance)
            v.pending_balance = actual
            updated.append({"id": v.id, "name": v.name, "oldBalance": old_b, "newBalance": float(actual)})
    db.commit()
    return {"success": True, "updatedCount": len(updated), "updated": updated}

@router.get("/vendors/{vendor_id}/statement")
def get_vendor_statement(
    vendor_id: int,
    start_date: Optional[str] = Query(None, alias="startDate"),
    end_date: Optional[str] = Query(None, alias="endDate"),
    db: Session = Depends(get_db)
):
    v = db.query(Vendor).filter(Vendor.id == vendor_id).first()
    if not v:
        raise HTTPException(status_code=404, detail="Vendor not found")

    bank_accounts = db.query(BankAccount).all()
    bank_accounts_map = {b.id: b.bank_name for b in bank_accounts}

    purchases = (
        db.query(Purchase)
        .options(
            joinedload(Purchase.items).joinedload(PurchaseItem.item),
            joinedload(Purchase.bank_account)
        )
        .filter(Purchase.vendor_id == vendor_id)
        .order_by(Purchase.date.asc(), Purchase.id.asc())
        .all()
    )
    returns = (
        db.query(PurchaseReturn)
        .options(
            joinedload(PurchaseReturn.items).joinedload(PurchaseReturnItem.item),
            joinedload(PurchaseReturn.bank_account)
        )
        .filter(or_(PurchaseReturn.vendor_id == vendor_id, PurchaseReturn.purchase.has(Purchase.vendor_id == vendor_id)))
        .order_by(PurchaseReturn.date.asc(), PurchaseReturn.id.asc())
        .all()
    )
    sales = (
        db.query(Sale)
        .options(
            joinedload(Sale.items).joinedload(SaleItem.item),
            joinedload(Sale.bank_account)
        )
        .filter(Sale.vendor_id == vendor_id)
        .order_by(Sale.date.asc(), Sale.id.asc())
        .all()
    )
    sale_returns = (
        db.query(SaleReturn)
        .options(
            joinedload(SaleReturn.items).joinedload(SaleReturnItem.item),
            joinedload(SaleReturn.bank_account)
        )
        .filter(or_(SaleReturn.vendor_id == vendor_id, SaleReturn.sale.has(Sale.vendor_id == vendor_id)))
        .order_by(SaleReturn.date.asc(), SaleReturn.id.asc())
        .all()
    )
    fts = db.query(FinancialTransaction).filter(
        FinancialTransaction.vendor_id == vendor_id,
        FinancialTransaction.transaction_type.in_(["vendor_payment", "customer_receipt", "vendor_journal"])
    ).order_by(FinancialTransaction.date.asc(), FinancialTransaction.id.asc()).all()

    all_events = []
    for p in purchases:
        total = float(p.total_amount or 0)
        discount = float(p.discount or 0)
        total_paid = float(p.paid_amount or 0)
        bank_paid = float(p.bank_paid or 0)
        cash_paid = max(0.0, total_paid - bank_paid)
        paid = total_paid
        bank_name = p.bank_account.bank_name if p.bank_account else (bank_accounts_map.get(p.bank_account_id, "Bank") if p.bank_account_id else "Bank")

        payment_breakdown = None
        if cash_paid > 0 and bank_paid > 0:
            payment_breakdown = f"[Paid: Cash Rs. {cash_paid:.2f} + Bank ({bank_name}) Rs. {bank_paid:.2f}]"
        elif cash_paid > 0:
            payment_breakdown = f"[Paid via Cash: Rs. {cash_paid:.2f}]"
        elif bank_paid > 0:
            payment_breakdown = f"[Paid via Bank ({bank_name}): Rs. {bank_paid:.2f}]"

        desc_header = f"Purchase #{p.id}"
        if payment_breakdown:
            desc_header += f" {payment_breakdown}"
        desc_lines = [desc_header]
        item_details = []
        if p.items:
            for pi in p.items:
                product_name = pi.item.name if pi.item and pi.item.name else f"Item #{pi.item_id}"
                cost = float(pi.cost or 0)
                qty = float(pi.quantity or 0)
                tot = float(pi.total or (cost * qty))
                qty_str = f"{int(qty)}" if qty == int(qty) else f"{qty:.2f}"
                desc_lines.append(f"• {product_name}: Rs. {cost:.2f} * {qty_str} = Rs. {tot:.2f}")
                item_details.append({
                    "itemId": pi.item_id,
                    "productName": product_name,
                    "unitPrice": cost,
                    "quantity": qty,
                    "totalPrice": tot,
                })
        if discount > 0:
            desc_lines.append(f"Discount: Rs. {discount:.2f}")
        if p.notes:
            desc_lines.append(f"Note: {p.notes}")

        description = "\n".join(desc_lines)

        all_events.append({
            "id": f"purchase-{p.id}",
            "date": p.date.isoformat() if p.date else datetime.now().isoformat(),
            "raw_date": p.date or datetime.min,
            "receiptNumber": p.id,
            "type": "Purchase",
            "description": description,
            "items": item_details,
            "billAmount": total,
            "discount": discount,
            "debit": total,
            "credit": paid + discount,
            "paidAmount": paid,
            "cashPaid": cash_paid,
            "bankPaid": bank_paid,
            "cash_paid": cash_paid,
            "bank_paid": bank_paid,
            "bankAccountId": p.bank_account_id if bank_paid > 0 else None,
            "bank_account_id": p.bank_account_id if bank_paid > 0 else None,
            "bankAccountName": bank_name if bank_paid > 0 else None,
            "bank_account_name": bank_name if bank_paid > 0 else None,
            "paymentBreakdown": payment_breakdown,
            "payment_breakdown": payment_breakdown,
            "isReturn": False
        })
    for pr in returns:
        amt = float(pr.total_amount or 0)
        c_paid = float(getattr(pr, "cash_paid", 0) or 0)
        b_paid = float(getattr(pr, "bank_paid", 0) or 0)
        ref_method = getattr(pr, "refund_method", "credit") or "credit"

        if c_paid == 0 and b_paid == 0:
            if ref_method == "cash":
                c_paid = amt
            elif ref_method == "bank":
                b_paid = amt

        cash_paid = c_paid
        bank_paid = b_paid
        ref_text = f" (Ref #{pr.purchase_id})" if pr.purchase_id else ""
        bank_name = pr.bank_account.bank_name if pr.bank_account else (bank_accounts_map.get(pr.bank_account_id, "Bank") if pr.bank_account_id else "Bank")

        vendor_credit = max(0.0, amt - (cash_paid + bank_paid))
        parts = []
        if cash_paid > 0:
            parts.append(f"Cash Rs. {cash_paid:.2f}")
        if bank_paid > 0:
            parts.append(f"Bank ({bank_name}) Rs. {bank_paid:.2f}")
        if vendor_credit > 0:
            parts.append(f"Vendor Credit Rs. {vendor_credit:.2f}")
        payment_breakdown = f"[Settlement: {' + '.join(parts)}]" if parts else f"[Vendor Credit: Rs. {amt:.2f}]"

        ref_method_label = "Split Refund" if (cash_paid > 0 and bank_paid > 0) else ("Cash Received" if cash_paid > 0 and vendor_credit == 0 else ("Bank Transfer" if bank_paid > 0 and vendor_credit == 0 else "Vendor Credit"))
        desc_header = f"Purchase Return #{pr.id}{ref_text} - {ref_method_label} {payment_breakdown}"
        desc_lines = [desc_header]
        item_details = []
        if pr.items:
            for pri in pr.items:
                product_name = pri.item.name if pri.item and pri.item.name else f"Item #{pri.item_id}"
                cost = float(pri.cost or 0)
                qty = float(pri.quantity or 0)
                tot = float(pri.total or (cost * qty))
                qty_str = f"{int(qty)}" if qty == int(qty) else f"{qty:.2f}"
                desc_lines.append(f"• {product_name}: Rs. {cost:.2f} * {qty_str} = Rs. {tot:.2f}")
                item_details.append({
                    "itemId": pri.item_id,
                    "productName": product_name,
                    "unitPrice": cost,
                    "quantity": qty,
                    "totalPrice": tot,
                })
        if pr.notes:
            desc_lines.append(f"Note: {pr.notes}")

        description = "\n".join(desc_lines)
        debit_val = cash_paid + bank_paid
        credit_val = amt

        all_events.append({
            "id": f"pr-{pr.id}",
            "date": pr.date.isoformat() if pr.date else datetime.now().isoformat(),
            "raw_date": pr.date or datetime.min,
            "receiptNumber": pr.id,
            "type": "Purchase Return",
            "description": description,
            "items": item_details,
            "debit": debit_val,
            "credit": credit_val,
            "paidAmount": amt,
            "cashPaid": cash_paid,
            "bankPaid": bank_paid,
            "cash_paid": cash_paid,
            "bank_paid": bank_paid,
            "bankAccountId": pr.bank_account_id if bank_paid > 0 else None,
            "bank_account_id": pr.bank_account_id if bank_paid > 0 else None,
            "bankAccountName": bank_name if bank_paid > 0 else None,
            "bank_account_name": bank_name if bank_paid > 0 else None,
            "paymentBreakdown": payment_breakdown,
            "payment_breakdown": payment_breakdown,
            "isReturn": True,
            "refundMethod": ref_method
        })
    for s in sales:
        total = float(s.total_amount or 0)
        discount = float(s.discount or 0)
        total_paid = float(s.paid_amount or 0)
        bank_paid = float(s.bank_paid or 0)
        cash_paid = max(0.0, total_paid - bank_paid)
        paid = total_paid
        bank_name = s.bank_account.bank_name if s.bank_account else (bank_accounts_map.get(s.bank_account_id, "Bank") if s.bank_account_id else "Bank")

        payment_breakdown = None
        if cash_paid > 0 and bank_paid > 0:
            payment_breakdown = f"[Received: Cash Rs. {cash_paid:.2f} + Bank ({bank_name}) Rs. {bank_paid:.2f}]"
        elif cash_paid > 0:
            payment_breakdown = f"[Received via Cash: Rs. {cash_paid:.2f}]"
        elif bank_paid > 0:
            payment_breakdown = f"[Received via Bank ({bank_name}): Rs. {bank_paid:.2f}]"

        desc_header = f"Sale Invoice #{s.id}"
        if payment_breakdown:
            desc_header += f" {payment_breakdown}"
        desc_lines = [desc_header]
        item_details = []
        if s.items:
            for si in s.items:
                product_name = si.item.name if si.item and si.item.name else f"Item #{si.item_id}"
                u_price = float(si.rate or 0)
                qty = float(si.quantity or 0)
                tot_price = float(si.total or (u_price * qty))
                qty_str = f"{int(qty)}" if qty == int(qty) else f"{qty:.2f}"
                desc_lines.append(f"• {product_name}: Rs. {u_price:.2f} * {qty_str} = Rs. {tot_price:.2f}")
                item_details.append({
                    "itemId": si.item_id,
                    "productName": product_name,
                    "unitPrice": u_price,
                    "quantity": qty,
                    "totalPrice": tot_price,
                })
        if discount > 0:
            desc_lines.append(f"Discount: Rs. {discount:.2f}")

        description = "\n".join(desc_lines)

        # In Vendor Statement (Payable perspective):
        # We sold goods to vendor worth total -> reduces our payable to vendor (Credit: total)
        # Vendor paid paid -> cancels the reduction (Debit: paid)
        # Net change = debit - credit = paid - total = -(total - paid)
        all_events.append({
            "id": f"sale-{s.id}",
            "date": s.date.isoformat() if s.date else datetime.now().isoformat(),
            "raw_date": s.date or datetime.min,
            "receiptNumber": s.id,
            "type": "Sale",
            "description": description,
            "items": item_details,
            "billAmount": total,
            "discount": discount,
            "debit": paid + discount,
            "credit": total,
            "paidAmount": paid,
            "cashPaid": cash_paid,
            "bankPaid": bank_paid,
            "cash_paid": cash_paid,
            "bank_paid": bank_paid,
            "bankAccountId": s.bank_account_id if bank_paid > 0 else None,
            "bank_account_id": s.bank_account_id if bank_paid > 0 else None,
            "bankAccountName": bank_name if bank_paid > 0 else None,
            "bank_account_name": bank_name if bank_paid > 0 else None,
            "paymentBreakdown": payment_breakdown,
            "payment_breakdown": payment_breakdown,
            "isReturn": False
        })
    for r in sale_returns:
        amt = float(r.total_amount or 0)
        c_paid = float(getattr(r, "cash_paid", 0) or 0)
        b_paid = float(getattr(r, "bank_paid", 0) or 0)
        ref_method = getattr(r, "refund_method", "credit") or "credit"

        if c_paid == 0 and b_paid == 0:
            if ref_method == "cash":
                c_paid = amt
            elif ref_method == "bank":
                b_paid = amt

        cash_paid = c_paid
        bank_paid = b_paid
        ref_text = f" (Ref #{r.sale_id})" if r.sale_id else ""
        bank_name = r.bank_account.bank_name if r.bank_account else (bank_accounts_map.get(r.bank_account_id, "Bank") if r.bank_account_id else "Bank")

        vendor_credit = max(0.0, amt - (cash_paid + bank_paid))
        parts = []
        if cash_paid > 0:
            parts.append(f"Cash Rs. {cash_paid:.2f}")
        if bank_paid > 0:
            parts.append(f"Bank ({bank_name}) Rs. {bank_paid:.2f}")
        if vendor_credit > 0:
            parts.append(f"Vendor Credit Rs. {vendor_credit:.2f}")
        payment_breakdown = f"[Settlement: {' + '.join(parts)}]" if parts else f"[Vendor Credit: Rs. {amt:.2f}]"

        ref_method_label = "Split Refund" if (cash_paid > 0 and bank_paid > 0) else ("Cash Refund" if cash_paid > 0 and vendor_credit == 0 else ("Bank Refund" if bank_paid > 0 and vendor_credit == 0 else "Vendor Credit"))
        desc_header = f"Sale Return #{r.id}{ref_text} - {ref_method_label} {payment_breakdown}"
        desc_lines = [desc_header]
        item_details = []
        if r.items:
            for ri in r.items:
                product_name = ri.item.name if ri.item and ri.item.name else f"Item #{ri.item_id}"
                u_price = float(ri.rate or 0)
                qty = float(ri.quantity or 0)
                tot_price = float(ri.total or (u_price * qty))
                qty_str = f"{int(qty)}" if qty == int(qty) else f"{qty:.2f}"
                desc_lines.append(f"• {product_name}: Rs. {u_price:.2f} * {qty_str} = Rs. {tot_price:.2f}")
                item_details.append({
                    "itemId": ri.item_id,
                    "productName": product_name,
                    "unitPrice": u_price,
                    "quantity": qty,
                    "totalPrice": tot_price,
                })
        if r.notes and r.notes not in ["Sale Return", "Return"]:
            desc_lines.append(f"Note: {r.notes}")

        description = "\n".join(desc_lines)
        debit_val = amt
        credit_val = cash_paid + bank_paid

        all_events.append({
            "id": f"sale-return-{r.id}",
            "date": r.date.isoformat() if r.date else datetime.now().isoformat(),
            "raw_date": r.date or datetime.min,
            "receiptNumber": r.id,
            "type": "Sale Return",
            "description": description,
            "items": item_details,
            "debit": debit_val,
            "credit": credit_val,
            "paidAmount": amt,
            "cashPaid": cash_paid,
            "bankPaid": bank_paid,
            "cash_paid": cash_paid,
            "bank_paid": bank_paid,
            "bankAccountId": r.bank_account_id if bank_paid > 0 else None,
            "bank_account_id": r.bank_account_id if bank_paid > 0 else None,
            "bankAccountName": bank_name if bank_paid > 0 else None,
            "bank_account_name": bank_name if bank_paid > 0 else None,
            "paymentBreakdown": payment_breakdown,
            "payment_breakdown": payment_breakdown,
            "isReturn": True,
            "refundMethod": ref_method
        })
    for ft in fts:
        amt = float(ft.amount or 0)
        bank_name = bank_accounts_map.get(ft.bank_account_id, "Bank") if ft.bank_account_id else "Bank"
        cash_paid = 0.0
        bank_paid = 0.0
        payment_breakdown = None

        if ft.transaction_type == "vendor_payment":
            # Outflow paid to vendor -> reduces payable owed to vendor (Credit = amt)
            debit = 0.0
            credit = amt
            tx_type = "Vendor Payment"
            if ft.account_type == "bank":
                bank_paid = amt
                payment_breakdown = f"[Paid via Bank ({bank_name}): Rs. {bank_paid:.2f}]"
            else:
                cash_paid = amt
                payment_breakdown = f"[Paid via Cash: Rs. {cash_paid:.2f}]"

            desc = f"Vendor Payment #{ft.reference_id or ft.id}"
            if ft.description and not ft.description.lower().startswith("vendor payment"):
                desc += f" - {ft.description}"
            desc += f" {payment_breakdown}"
            if ft.notes and ft.notes.strip():
                desc += f" ({ft.notes.strip()})"
        elif ft.transaction_type == "customer_receipt":
            # Inflow received back from vendor -> increases payable / reduces advance (Debit = amt)
            debit = amt
            credit = 0.0
            tx_type = "Vendor Receipt"
            if ft.account_type == "bank":
                bank_paid = amt
                payment_breakdown = f"[Received via Bank ({bank_name}): Rs. {bank_paid:.2f}]"
            else:
                cash_paid = amt
                payment_breakdown = f"[Received via Cash: Rs. {cash_paid:.2f}]"

            desc = f"Payment Received #{ft.reference_id or ft.id}"
            if ft.description and not ft.description.lower().startswith("payment received"):
                desc += f" - {ft.description}"
            desc += f" {payment_breakdown}"
            if ft.notes and ft.notes.strip():
                desc += f" ({ft.notes.strip()})"
        else:  # vendor_journal
            is_debit = "DEBIT" in (ft.notes or "").upper() or "DEBIT" in (ft.description or "").upper()
            if is_debit:
                # Debit decreases pending balance
                debit = 0.0
                credit = amt
                tx_type = "Journal Debit"
                action_word = "Paid"
            else:
                # Credit increases pending balance
                debit = amt
                credit = 0.0
                tx_type = "Journal Credit"
                action_word = "Received"

            if ft.account_type == "bank":
                bank_paid = amt
                payment_breakdown = f"[{action_word} via Bank ({bank_name}): Rs. {bank_paid:.2f}]"
            elif ft.account_type == "cash":
                cash_paid = amt
                payment_breakdown = f"[{action_word} via Cash: Rs. {cash_paid:.2f}]"

            desc = ft.description or f"Journal Entry ({'Debit' if is_debit else 'Credit'})"
            if payment_breakdown and payment_breakdown not in desc:
                desc += f" {payment_breakdown}"
            if ft.notes and ft.notes.strip() and ft.notes.strip() not in desc:
                desc += f" ({ft.notes.strip()})"

        all_events.append({
            "id": f"ft-{ft.id}",
            "date": ft.date.isoformat() if ft.date else datetime.now().isoformat(),
            "raw_date": ft.date or datetime.min,
            "receiptNumber": ft.reference_id or ft.id,
            "type": tx_type,
            "description": desc,
            "debit": debit,
            "credit": credit,
            "paidAmount": credit,
            "cashPaid": cash_paid,
            "bankPaid": bank_paid,
            "cash_paid": cash_paid,
            "bank_paid": bank_paid,
            "bankAccountId": ft.bank_account_id if bank_paid > 0 else None,
            "bank_account_id": ft.bank_account_id if bank_paid > 0 else None,
            "bankAccountName": bank_name if bank_paid > 0 else None,
            "bank_account_name": bank_name if bank_paid > 0 else None,
            "paymentBreakdown": payment_breakdown,
            "payment_breakdown": payment_breakdown,
            "isReturn": False
        })

    all_events.sort(key=lambda x: (_to_naive_dt(x["raw_date"]), x["id"]))

    start_dt = None
    if isinstance(start_date, str) and start_date.strip():
        try:
            start_dt = datetime.strptime(start_date.strip(), "%Y-%m-%d")
        except ValueError:
            pass
    end_dt = None
    if isinstance(end_date, str) and end_date.strip():
        try:
            end_dt = datetime.strptime(end_date.strip(), "%Y-%m-%d").replace(hour=23, minute=59, second=59)
        except ValueError:
            pass

    opening_balance = round2(getattr(v, "opening_balance", 0) or 0)
    current_balance = opening_balance
    filtered_txs = []

    # First pass: calculate opening balance from vendor base opening_balance + all events prior to start_dt
    for tx in all_events:
        tx_dt = _to_naive_dt(tx["raw_date"])
        debit_d = round2(tx["debit"])
        credit_d = round2(tx["credit"])
        net_d = debit_d - credit_d
        if start_dt and tx_dt < start_dt:
            opening_balance += net_d

    # Second pass: calculate running balance starting from opening balance for period transactions
    current_balance = opening_balance
    for tx in all_events:
        tx_dt = _to_naive_dt(tx["raw_date"])
        if start_dt and tx_dt < start_dt:
            continue
        if end_dt and tx_dt > end_dt:
            continue

        debit_d = round2(tx["debit"])
        credit_d = round2(tx["credit"])
        net_d = debit_d - credit_d
        current_balance += net_d
        tx_balance = float(current_balance)

        filtered_txs.append({
            "id": tx["id"],
            "date": tx["date"],
            "receiptNumber": tx["receiptNumber"],
            "type": tx["type"],
            "description": tx["description"],
            "items": tx.get("items", []),
            "billAmount": float(round2(tx.get("billAmount", tx["debit"]))),
            "discount": float(round2(tx.get("discount", 0.0))),
            "debit": float(debit_d),
            "credit": float(credit_d),
            "paidAmount": float(round2(tx["paidAmount"])),
            "cashPaid": float(round2(tx.get("cashPaid", 0.0))),
            "bankPaid": float(round2(tx.get("bankPaid", 0.0))),
            "cash_paid": float(round2(tx.get("cash_paid", 0.0))),
            "bank_paid": float(round2(tx.get("bank_paid", 0.0))),
            "bankAccountId": tx.get("bankAccountId"),
            "bank_account_id": tx.get("bank_account_id"),
            "bankAccountName": tx.get("bankAccountName"),
            "bank_account_name": tx.get("bank_account_name"),
            "paymentBreakdown": tx.get("paymentBreakdown"),
            "payment_breakdown": tx.get("payment_breakdown"),
            "balance": tx_balance,
            "isReturn": tx["isReturn"],
            "refundMethod": tx.get("refundMethod"),
        })

    closing_balance = float(current_balance)

    return {
        "vendor": serialize_vendor(v),
        "openingBalance": float(opening_balance),
        "previousBalance": float(opening_balance),
        "closingBalance": closing_balance,
        "transactions": filtered_txs
    }

@router.post("/vendors/{vendor_id}/journal", status_code=201)
def create_vendor_journal(
    vendor_id: int,
    data: Dict[str, Any],
    db: Session = Depends(get_db)
):
    vend = db.query(Vendor).filter(Vendor.id == vendor_id, Vendor.is_active == True).with_for_update().first()
    if not vend:
        raise HTTPException(status_code=404, detail="Vendor not found")

    entry_type = (data.get("entryType") or data.get("entry_type") or "").strip().lower()
    if entry_type not in ["debit", "credit"]:
        raise HTTPException(status_code=400, detail="Entry type must be 'debit' or 'credit'")

    try:
        amount = round2(Decimal(str(data.get("amount", 0))))
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid amount")

    if amount <= 0:
        raise HTTPException(status_code=400, detail="Amount must be greater than zero")

    date_val = data.get("date") or data.get("transactionDate")
    tx_date = datetime.now()
    if date_val:
        try:
            tx_date = datetime.strptime(str(date_val)[:10], "%Y-%m-%d").replace(
                hour=datetime.now().hour, minute=datetime.now().minute, second=datetime.now().second
            )
        except Exception:
            tx_date = datetime.now()

    description = str(data.get("description") or data.get("notes") or "").strip()
    reference = str(data.get("reference") or data.get("referenceNumber") or "").strip()
    payment_method = str(data.get("paymentMethod") or data.get("offsetAccount") or "none").strip().lower()
    bank_account_id = data.get("bankAccountId") or data.get("bank_account_id")

    # Update Vendor Pending Balance:
    # Debit vendor: decreases pending balance (- liability)
    # Credit vendor: increases pending balance (+ liability)
    if entry_type == "debit":
        vend.pending_balance = round2(vend.pending_balance) - amount
        if payment_method == "cash":
            cash = db.query(CashBalance).with_for_update().first()
            if not cash:
                cash = CashBalance(balance=0)
                db.add(cash)
                db.flush()
            cash.balance = round2(cash.balance) - amount
        elif payment_method == "bank":
            if not bank_account_id:
                raise HTTPException(status_code=400, detail="Bank account is required when offset account is Bank")
            bank = db.query(BankAccount).filter(BankAccount.id == bank_account_id).with_for_update().first()
            if not bank:
                raise HTTPException(status_code=404, detail="Bank account not found")
            bank.balance = round2(bank.balance) - amount
    else:  # credit
        vend.pending_balance = round2(vend.pending_balance) + amount
        if payment_method == "cash":
            cash = db.query(CashBalance).with_for_update().first()
            if not cash:
                cash = CashBalance(balance=0)
                db.add(cash)
                db.flush()
            cash.balance = round2(cash.balance) + amount
        elif payment_method == "bank":
            if not bank_account_id:
                raise HTTPException(status_code=400, detail="Bank account is required when offset account is Bank")
            bank = db.query(BankAccount).filter(BankAccount.id == bank_account_id).with_for_update().first()
            if not bank:
                raise HTTPException(status_code=404, detail="Bank account not found")
            bank.balance = round2(bank.balance) + amount

    ref_id = int(reference) if (reference and reference.isdigit()) else None
    ref_note = f" (Ref: {reference})" if reference else ""

    vend.last_visit = tx_date

    ft = FinancialTransaction(
        date=tx_date,
        account_type=payment_method if payment_method in ["cash", "bank"] else "journal",
        bank_account_id=bank_account_id if payment_method == "bank" else None,
        transaction_type="vendor_journal",
        amount=amount,
        notes=f"{entry_type.upper()}: {description}{ref_note}".strip(),
        description=f"Journal {entry_type.upper()} - {vend.name}: {description}{ref_note}".strip(),
        reference_id=ref_id,
        reference_type="journal",
        vendor_id=vend.id
    )
    db.add(ft)
    db.commit()
    db.refresh(ft)
    db.refresh(vend)

    return {
        "success": True,
        "id": ft.id,
        "vendorId": vend.id,
        "entryType": entry_type,
        "amount": float(amount),
        "pendingBalance": float(vend.pending_balance),
        "message": f"Vendor journal {entry_type} entry recorded successfully"
    }


# --- Phone Book ---

def serialize_phone_book_entry(entry: PhoneBookEntry) -> Dict[str, Any]:
    return {
        "id": entry.id,
        "name": entry.name,
        "phone": entry.phone or "",
        "category": entry.category or "Other",
        "address": entry.address or "",
        "cityName": entry.city_name or "",
        "city_name": entry.city_name or "",
        "businessName": entry.business_name or "",
        "business_name": entry.business_name or "",
        "notes": entry.notes or "",
        "createdAt": entry.created_at.isoformat() if entry.created_at else None,
        "created_at": entry.created_at.isoformat() if entry.created_at else None,
        "updatedAt": entry.updated_at.isoformat() if entry.updated_at else None,
        "updated_at": entry.updated_at.isoformat() if entry.updated_at else None,
    }

@router.get("/phone-book")
def get_phone_book_entries(db: Session = Depends(get_db)):
    entries = db.query(PhoneBookEntry).order_by(PhoneBookEntry.id.asc()).all()
    return [serialize_phone_book_entry(e) for e in entries]

@router.post("/phone-book", status_code=201)
def create_phone_book_entry(entry: PhoneBookEntryCreate, db: Session = Depends(get_db)):
    data = entry.model_dump(exclude_unset=True)
    db_entry = PhoneBookEntry(
        name=data.get("name"),
        phone=data.get("phone"),
        category=data.get("category", "Other"),
        address=data.get("address"),
        city_name=data.get("city_name"),
        business_name=data.get("business_name"),
        notes=data.get("notes"),
    )
    db.add(db_entry)
    db.commit()
    db.refresh(db_entry)
    return serialize_phone_book_entry(db_entry)

@router.put("/phone-book/{id}")
def update_phone_book_entry(id: int, entry: PhoneBookEntryUpdate, db: Session = Depends(get_db)):
    db_entry = db.query(PhoneBookEntry).filter(PhoneBookEntry.id == id).first()
    if not db_entry:
        raise HTTPException(status_code=404, detail="Contact not found")
        
    update_data = entry.model_dump(exclude_unset=True)
    for key, value in update_data.items():
        if hasattr(db_entry, key):
            setattr(db_entry, key, value)
            
    if "city_name" in update_data:
        db_entry.city_name = update_data["city_name"]
    if "business_name" in update_data:
        db_entry.business_name = update_data["business_name"]
        
    db.commit()
    db.refresh(db_entry)
    return serialize_phone_book_entry(db_entry)

@router.delete("/phone-book/{id}", dependencies=[Depends(require_admin)])
def delete_phone_book_entry(id: int, db: Session = Depends(get_db)):
    db_entry = db.query(PhoneBookEntry).filter(PhoneBookEntry.id == id).first()
    if not db_entry:
        raise HTTPException(status_code=404, detail="Contact not found")
        
    db.delete(db_entry)
    db.commit()
    return {"success": True}


# --- Employees ---

def _get_effective_monthly_salary_on_date(
    target_date: date,
    salary_history: List[EmployeeSalaryHistory],
    fallback_salary: Decimal,
) -> Decimal:
    """Returns the active monthly salary effective on target_date (excludes future-effective revisions)."""
    active_sal = None
    for h in salary_history:
        eff_from = h.effective_from
        eff_to = h.effective_to
        if eff_from and eff_from <= target_date and (eff_to is None or eff_to >= target_date):
            active_sal = round2(h.salary or 0)
    if active_sal is not None:
        return active_sal
    return round2(fallback_salary or 0)


@router.get("/employees")
def get_employees(db: Session = Depends(get_db)):
    from collections import defaultdict
    employees = (
        db.query(Employee)
        .filter(Employee.status != "deleted")
        .options(selectinload(Employee.salary_history))
        .all()
    )
    if not employees:
        return []

    # 3 bounded batch queries (eliminates N+1) using exact payroll-summary formula
    hist_by_emp: Dict[int, List[EmployeeSalaryHistory]] = defaultdict(list)
    for h in db.query(EmployeeSalaryHistory).order_by(EmployeeSalaryHistory.effective_from.asc()).all():
        hist_by_emp[h.employee_id].append(h)

    att_by_emp: Dict[int, List[Attendance]] = defaultdict(list)
    for a in db.query(Attendance).filter(Attendance.status.in_(["present", "half_day"])).all():
        att_by_emp[a.employee_id].append(a)

    paid_by_emp: Dict[int, Decimal] = {
        emp_id: round2(total_paid or 0)
        for emp_id, total_paid in db.query(
            Salary.employee_id,
            func.coalesce(func.sum(Salary.amount), 0),
        ).group_by(Salary.employee_id).all()
    }

    today_d = datetime.now().date()
    result = []
    for e in employees:
        data = serialize_employee(e)
        s_hist = hist_by_emp.get(e.id, [])
        fallback_sal = round2(e.salary or 0)

        # Exact same day-by-day earned salary logic as get_payroll_summary
        earned_raw = Decimal("0.00")
        for a in att_by_emp.get(e.id, []):
            a_d = a.date.date() if isinstance(a.date, datetime) else a.date
            day_rate = get_daily_rate_for_date(a_d, s_hist, fallback_sal)
            if a.status == "half_day":
                earned_raw += day_rate / Decimal("2")
            else:
                earned_raw += day_rate
        earned_salary = round2(earned_raw)
        total_paid = paid_by_emp.get(e.id, Decimal("0.00"))
        total_payable = round2(round2(e.previous_balance or 0) + earned_salary - total_paid)
        effective_monthly = _get_effective_monthly_salary_on_date(today_d, s_hist, fallback_sal)

        data["totalPayable"] = float(total_payable)
        data["total_payable"] = float(total_payable)
        data["effectiveMonthlySalary"] = float(effective_monthly)
        data["effective_monthly_salary"] = float(effective_monthly)
        result.append(data)

    return result

@router.post("/employees", status_code=201)
def create_employee(employee: EmployeeCreate, db: Session = Depends(get_db)):
    emp_data = employee.model_dump(exclude_unset=True)
    effective_date_val = emp_data.pop("effective_date", None)
    joining_date_val = emp_data.get("joining_date")

    if effective_date_val is not None and joining_date_val is not None and effective_date_val < joining_date_val:
        raise HTTPException(
            status_code=400,
            detail=f"Salary effective date ({effective_date_val.isoformat()}) cannot be earlier than joining date ({joining_date_val.isoformat()})."
        )

    db_employee = Employee(**emp_data)
    db.add(db_employee)
    try:
        db.commit()
        db.refresh(db_employee)

        # Seed initial salary history
        init_salary = float(db_employee.salary or 0)
        eff_from = effective_date_val or db_employee.joining_date or datetime.now().date()
        sal_history = EmployeeSalaryHistory(
            employee_id=db_employee.id,
            salary=init_salary,
            effective_from=eff_from,
            effective_to=None,
            notes="Initial joining salary"
        )
        db.add(sal_history)
        db.commit()

        return serialize_employee(db_employee)
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="An entry with this name already exists. Please use a unique name.")

@router.put("/employees/{id}")
def update_employee(id: int, employee: EmployeeUpdate, db: Session = Depends(get_db)):
    db_employee = db.query(Employee).filter(Employee.id == id).first()
    if not db_employee:
        raise HTTPException(status_code=404, detail="Employee not found")

    update_data = employee.model_dump(exclude_unset=True)
    effective_date_val = update_data.pop("effective_date", None)

    old_joining_date = db_employee.joining_date
    new_joining_date = update_data.get("joining_date", old_joining_date)

    # Validate revised joining date against existing attendance records (never silently delete)
    if "joining_date" in update_data and new_joining_date is not None:
        conflicting_att = db.query(Attendance).filter(
            Attendance.employee_id == id,
            Attendance.date < new_joining_date
        ).order_by(Attendance.date.asc()).first()
        if conflicting_att:
            raise HTTPException(
                status_code=400,
                detail=(
                    f"Cannot change joining date to {new_joining_date.isoformat()} because attendance "
                    f"records exist starting from {conflicting_att.date.isoformat()}. "
                    "Existing attendance records will not be deleted."
                )
            )

    # Parse optional effective_date
    eff_date = None
    if effective_date_val:
        if isinstance(effective_date_val, str):
            try:
                eff_date = datetime.strptime(effective_date_val[:10], "%Y-%m-%d").date()
            except Exception:
                eff_date = None
        elif isinstance(effective_date_val, datetime):
            eff_date = effective_date_val.date()
        elif isinstance(effective_date_val, date):
            eff_date = effective_date_val

    effective_joining_date = new_joining_date or old_joining_date
    new_salary_val = update_data.get("salary")
    old_sal_float = float(db_employee.salary or 0)
    salary_changed = new_salary_val is not None and abs(float(new_salary_val) - old_sal_float) > 0.001
    joining_moved_back = (
        "joining_date" in update_data
        and new_joining_date is not None
        and (old_joining_date is None or new_joining_date < old_joining_date)
    )

    existing_history = db.query(EmployeeSalaryHistory).filter(
        EmployeeSalaryHistory.employee_id == id
    ).order_by(EmployeeSalaryHistory.effective_from.asc()).all()

    if salary_changed:
        new_sal_float = float(new_salary_val)
        eff_date = eff_date or datetime.now().date()
        if effective_joining_date and eff_date < effective_joining_date:
            raise HTTPException(
                status_code=400,
                detail=f"Salary effective date ({eff_date.isoformat()}) cannot be earlier than joining date ({effective_joining_date.isoformat()})."
            )

        if not existing_history:
            prior_from = effective_joining_date or eff_date
            if prior_from < eff_date:
                db.add(EmployeeSalaryHistory(
                    employee_id=id,
                    salary=old_sal_float,
                    effective_from=prior_from,
                    effective_to=eff_date - timedelta(days=1),
                    notes="Initial joining salary"
                ))
            db.add(EmployeeSalaryHistory(
                employee_id=id,
                salary=new_sal_float,
                effective_from=eff_date,
                effective_to=None,
                notes=f"Updated to Rs. {new_sal_float:,.2f}"
            ))
        else:
            # If joining date also moved backwards before the earliest tier, extend the initial tier
            if joining_moved_back and new_joining_date < existing_history[0].effective_from and new_joining_date < eff_date:
                existing_history[0].effective_from = new_joining_date

            exact_match = next((h for h in existing_history if h.effective_from == eff_date), None)
            if exact_match:
                exact_match.salary = new_sal_float
                exact_match.notes = f"Updated to Rs. {new_sal_float:,.2f}"
            elif eff_date < existing_history[0].effective_from:
                db.add(EmployeeSalaryHistory(
                    employee_id=id,
                    salary=new_sal_float,
                    effective_from=eff_date,
                    effective_to=existing_history[0].effective_from - timedelta(days=1),
                    notes=f"Updated to Rs. {new_sal_float:,.2f}"
                ))
            else:
                # Find the tier covering eff_date and split it while preserving all subsequent tiers
                covering = None
                for h in existing_history:
                    if h.effective_from < eff_date and (h.effective_to is None or eff_date <= h.effective_to):
                        covering = h
                        break
                if covering:
                    old_effective_to = covering.effective_to
                    covering.effective_to = eff_date - timedelta(days=1)
                    db.add(EmployeeSalaryHistory(
                        employee_id=id,
                        salary=new_sal_float,
                        effective_from=eff_date,
                        effective_to=old_effective_to,
                        notes=f"Updated to Rs. {new_sal_float:,.2f}"
                    ))
                else:
                    last_hist = existing_history[-1]
                    last_hist.effective_to = eff_date - timedelta(days=1)
                    db.add(EmployeeSalaryHistory(
                        employee_id=id,
                        salary=new_sal_float,
                        effective_from=eff_date,
                        effective_to=None,
                        notes=f"Updated to Rs. {new_sal_float:,.2f}"
                    ))

        # Keep employee.salary aligned with the latest (most recent effective_from) tier
        db.flush()
        latest_hist = db.query(EmployeeSalaryHistory).filter(
            EmployeeSalaryHistory.employee_id == id
        ).order_by(EmployeeSalaryHistory.effective_from.desc()).first()
        if latest_hist:
            update_data["salary"] = latest_hist.salary
    elif joining_moved_back or eff_date is not None:
        if eff_date is not None and effective_joining_date and eff_date < effective_joining_date:
            raise HTTPException(
                status_code=400,
                detail=f"Salary effective date ({eff_date.isoformat()}) cannot be earlier than joining date ({effective_joining_date.isoformat()})."
            )
        if existing_history:
            earliest = existing_history[0]
            if len(existing_history) == 1 and eff_date is not None:
                earliest.effective_from = eff_date
            elif eff_date is not None and eff_date < earliest.effective_from:
                earliest.effective_from = eff_date
            elif joining_moved_back and new_joining_date < earliest.effective_from:
                earliest.effective_from = new_joining_date
        else:
            db.add(EmployeeSalaryHistory(
                employee_id=id,
                salary=old_sal_float,
                effective_from=eff_date or effective_joining_date or datetime.now().date(),
                effective_to=None,
                notes="Initial joining salary"
            ))

    for key, value in update_data.items():
        setattr(db_employee, key, value)

    try:
        db.commit()
        db.refresh(db_employee)
        return serialize_employee(db_employee)
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="An entry with this name already exists. Please use a unique name.")

@router.delete("/employees/{id}", dependencies=[Depends(require_admin)])
def delete_employee(id: int, request: Request = None, db: Session = Depends(get_db)):
    from backend.security.audit import record_audit_log
    from backend.api.auth import get_current_user
    acting_user = get_current_user(request, db) if request else None

    db_employee = db.query(Employee).filter(Employee.id == id).first()
    if not db_employee:
        raise HTTPException(status_code=404, detail="Employee not found")

    prev_state = serialize_employee(db_employee)
    db_employee.status = "deleted"

    record_audit_log(
        db=db,
        operation_type="DEACTIVATE",
        record_type="employee",
        record_id=id,
        acting_user=acting_user,
        previous_state=prev_state,
        financial_impact=float(db_employee.previous_balance or 0),
        outcome="SUCCESS",
        reason="Admin soft-deleted employee record; historical attendance and salary records preserved",
        client_ip=request.client.host if request and request.client else None
    )
    db.commit()
    return {"ok": True, "message": "Employee soft-deleted"}

@router.get("/employees/{employee_id}/salary-history")
def get_employee_salary_history(employee_id: int, db: Session = Depends(get_db)):
    emp = db.query(Employee).filter(Employee.id == employee_id).first()
    if not emp:
        raise HTTPException(status_code=404, detail="Employee not found")
    history = db.query(EmployeeSalaryHistory).filter(
        EmployeeSalaryHistory.employee_id == employee_id
    ).order_by(EmployeeSalaryHistory.effective_from.desc()).all()
    return [serialize_salary_history(h) for h in history]

@router.get("/employees/{employee_id}/payroll-summary")
def get_payroll_summary(
    employee_id: int,
    start_date: Optional[str] = Query(None, alias="startDate"),
    end_date: Optional[str] = Query(None, alias="endDate"),
    db: Session = Depends(get_db)
):
    emp = db.query(Employee).filter(Employee.id == employee_id).first()
    if not emp:
        raise HTTPException(status_code=404, detail="Employee not found")

    start_d = None
    if start_date:
        try:
            start_d = datetime.strptime(start_date[:10], "%Y-%m-%d").date()
        except Exception:
            start_d = None

    end_d = None
    if end_date:
        try:
            end_d = datetime.strptime(end_date[:10], "%Y-%m-%d").date()
        except Exception:
            end_d = None

    # Retrieve employee salary history
    salary_history = db.query(EmployeeSalaryHistory).filter(
        EmployeeSalaryHistory.employee_id == employee_id
    ).order_by(EmployeeSalaryHistory.effective_from.asc()).all()

    monthly_salary = round2(emp.salary or 0)
    daily_rate = (monthly_salary / Decimal("30")) if monthly_salary > 0 else Decimal("0.00")

    # Current period attendance
    att_query = db.query(Attendance).filter(Attendance.employee_id == employee_id)
    if start_d:
        att_query = att_query.filter(Attendance.date >= start_d)
    if end_d:
        att_query = att_query.filter(Attendance.date <= end_d)
    att_records = att_query.all()

    total_presents = sum(1 for a in att_records if a.status == "present")
    total_half_days = sum(1 for a in att_records if a.status == "half_day")
    total_absents = sum(1 for a in att_records if a.status == "absent")
    total_working_days = float(total_presents + (total_half_days * 0.5)) if att_records else 0

    # Compute earned salary day by day using the active rate on each attendance date
    earned_salary_raw = Decimal("0.00")
    for a in att_records:
        if a.status in ("present", "half_day"):
            a_d = a.date
            if isinstance(a_d, datetime):
                a_d = a_d.date()
            day_rate = get_daily_rate_for_date(a_d, salary_history, monthly_salary)
            if a.status == "half_day":
                earned_salary_raw += day_rate / Decimal("2")
            else:
                earned_salary_raw += day_rate
    earned_salary = round2(earned_salary_raw)

    # Current period payments
    sal_query = db.query(Salary).filter(Salary.employee_id == employee_id)
    if start_date:
        sal_query = sal_query.filter(Salary.payment_date >= start_date)
    if end_date:
        sal_query = sal_query.filter(Salary.payment_date <= f"{end_date} 23:59:59")
    salaries = sal_query.order_by(Salary.payment_date.desc(), Salary.id.desc()).all()
    partial_withdrawals = round2(sum((round2(s.amount) for s in salaries), Decimal("0.00")))
    payments = [serialize_salary(s) for s in salaries]

    # Prior period attendance and payments (before start_date)
    prior_payments = Decimal("0.00")
    prior_working_days = Decimal("0")
    prior_earned_raw = Decimal("0.00")
    if start_date:
        prior_sal_query = db.query(Salary).filter(
            Salary.employee_id == employee_id,
            Salary.payment_date < start_date
        )
        prior_payments = round2(sum((round2(s.amount) for s in prior_sal_query.all()), Decimal("0.00")))

        prior_att_query = db.query(Attendance).filter(
            Attendance.employee_id == employee_id
        )
        if start_d:
            prior_att_query = prior_att_query.filter(Attendance.date < start_d)
        
        prior_records = prior_att_query.all()
        for a in prior_records:
            if a.status in ("present", "half_day"):
                a_d = a.date
                if isinstance(a_d, datetime):
                    a_d = a_d.date()
                day_rate = get_daily_rate_for_date(a_d, salary_history, monthly_salary)
                if a.status == "half_day":
                    prior_working_days += Decimal("0.5")
                    prior_earned_raw += day_rate / Decimal("2")
                else:
                    prior_working_days += Decimal("1")
                    prior_earned_raw += day_rate

    prior_earned_salary = round2(prior_earned_raw)
    opening_balance = round2(round2(emp.previous_balance or 0) + prior_earned_salary - prior_payments)
    opening_balance_type = "payable" if opening_balance >= 0 else "receivable"

    remaining_earned_salary = round2(earned_salary - partial_withdrawals)
    net_balance = round2(opening_balance + remaining_earned_salary)
    balance_type = "payable" if net_balance >= 0 else "receivable"
    advance_taken = round2(abs(opening_balance)) if opening_balance < 0 else Decimal("0.00")

    return {
        "employee": serialize_employee(emp),
        "dateRange": {
            "startDate": start_date or "",
            "endDate": end_date or "",
            "eligibleStart": start_date or None,
            "eligibleEnd": end_date or None,
        },
        "totalWorkingDays": total_working_days,
        "totalEligibleDays": len(att_records),
        "totalPresents": total_presents,
        "totalHalfDays": total_half_days,
        "totalAbsents": total_absents,
        "monthlySalary": float(monthly_salary),
        "dailySalary": float(round2(daily_rate)),
        "earnedSalary": float(earned_salary),
        "partialWithdrawals": float(partial_withdrawals),
        "priorEarnedSalary": float(prior_earned_salary),
        "priorPayments": float(prior_payments),
        "priorWorkingDays": float(prior_working_days),
        "previousBalance": float(round2(emp.previous_balance or 0)),
        "openingBalance": float(opening_balance),
        "openingBalanceType": opening_balance_type,
        "remainingEarnedSalary": float(remaining_earned_salary),
        "advanceTaken": float(advance_taken),
        "netBalance": float(net_balance),
        "balanceType": balance_type,
        "payments": payments,
        "salaryHistory": [serialize_salary_history(h) for h in salary_history],
    }

@router.post("/employees/{employee_id}/payments", status_code=201)
def create_employee_payment(
    employee_id: int,
    data: Dict[str, Any],
    db: Session = Depends(get_db)
):
    emp = db.query(Employee).filter(Employee.id == employee_id).first()
    if not emp:
        raise HTTPException(status_code=404, detail="Employee not found")

    amount = round2(data.get("amount") or 0)
    if amount <= 0:
        raise HTTPException(status_code=400, detail="Payment amount must be greater than zero")

    payment_method = (data.get("paymentMethod") or data.get("payment_method") or "cash").lower().strip()
    bank_account_id = data.get("bankAccountId") or data.get("bank_account_id")
    notes = data.get("notes") or ""
    raw_payment_date = data.get("paymentDate") or data.get("payment_date")
    payment_dt = None
    if raw_payment_date:
        if isinstance(raw_payment_date, datetime):
            payment_dt = raw_payment_date
        elif isinstance(raw_payment_date, str) and raw_payment_date.strip():
            try:
                payment_dt = datetime.strptime(raw_payment_date.strip()[:10], "%Y-%m-%d")
            except Exception:
                payment_dt = None
    current_month = (payment_dt or datetime.now()).strftime("%B %Y")

    salary_kwargs = dict(
        employee_id=employee_id,
        month=data.get("month") or current_month,
        amount=amount,
        payment_method=payment_method,
        bank_account_id=bank_account_id,
        notes=notes,
    )
    if payment_dt is not None:
        salary_kwargs["payment_date"] = payment_dt

    salary_data = SalaryCreate(**salary_kwargs)
    res = create_salary(salary_data, db)
    return serialize_salary(res) if isinstance(res, Salary) else res


# --- Attendance ---

@router.get("/attendance")
def get_attendance(db: Session = Depends(get_db)):
    attendance = db.query(Attendance).all()
    return [serialize_attendance(a) for a in attendance]

@router.post("/attendance", status_code=201)
def create_attendance(attendance: Union[AttendanceCreate, List[AttendanceCreate]], db: Session = Depends(get_db)):
    items = attendance if isinstance(attendance, list) else [attendance]
    results = []
    emp_cache: Dict[int, Employee] = {}

    for item in items:
        emp = emp_cache.get(item.employee_id)
        if emp is None:
            emp = db.query(Employee).filter(Employee.id == item.employee_id).first()
            if not emp:
                raise HTTPException(status_code=404, detail=f"Employee {item.employee_id} not found")
            emp_cache[item.employee_id] = emp

        # Resolve date
        d_val = item.date
        if isinstance(d_val, str):
            try:
                d_val = datetime.strptime(d_val[:10], "%Y-%m-%d").date()
            except Exception:
                d_val = datetime.now().date()
        elif isinstance(d_val, datetime):
            d_val = d_val.date()
        elif not d_val:
            d_val = datetime.now().date()

        if d_val > date.today():
            raise HTTPException(status_code=400, detail="Cannot mark attendance for future dates")

        if emp.joining_date and d_val < emp.joining_date:
            raise HTTPException(
                status_code=400,
                detail=f"Cannot mark attendance before employee joining date ({emp.joining_date.isoformat()})"
            )

        existing = db.query(Attendance).filter(
            Attendance.employee_id == item.employee_id,
            Attendance.date == d_val
        ).first()

        status_str = (item.status or "").strip().lower()

        if status_str not in ("present", "absent", "half_day"):
            raise HTTPException(
                status_code=400,
                detail="Attendance status must be 'present', 'absent', or 'half_day' (blank is not allowed)"
            )

        if existing:
            existing.status = status_str
            existing.check_in = item.check_in
            existing.check_out = item.check_out
            if item.notes is not None:
                existing.notes = item.notes
            results.append(existing)
        else:
            new_att = Attendance(
                employee_id=item.employee_id,
                date=d_val,
                status=status_str,
                check_in=item.check_in,
                check_out=item.check_out,
                notes=item.notes
            )
            db.add(new_att)
            results.append(new_att)

    db.commit()
    for r in results:
        db.refresh(r)

    if isinstance(attendance, list):
        return [serialize_attendance(r) for r in results]
    elif results:
        return serialize_attendance(results[0])
    else:
        return {"ok": True, "message": "Attendance updated"}


# --- Salaries ---

@router.get("/salaries")
def get_salaries(db: Session = Depends(get_db)):
    salaries = db.query(Salary).order_by(Salary.payment_date.desc(), Salary.id.desc()).all()
    return [serialize_salary(s) for s in salaries]

@router.post("/salaries", status_code=201)
def create_salary(salary: SalaryCreate, db: Session = Depends(get_db)):
    amount = round2(salary.amount)
    if amount <= 0:
        raise HTTPException(status_code=400, detail="Salary amount must be greater than zero")

    db_employee = db.query(Employee).filter(Employee.id == salary.employee_id).first()
    if not db_employee:
        raise HTTPException(status_code=404, detail="Employee not found")

    try:
        salary_payload = salary.model_dump(exclude_unset=True)
        raw_pd = salary_payload.get("payment_date")
        if isinstance(raw_pd, str):
            raw_pd = raw_pd.strip()
            if raw_pd:
                try:
                    salary_payload["payment_date"] = datetime.strptime(raw_pd[:10], "%Y-%m-%d")
                except Exception:
                    raise HTTPException(status_code=400, detail="Invalid payment date format. Expected YYYY-MM-DD.")
            else:
                salary_payload.pop("payment_date", None)

        method = (salary.payment_method or "cash").lower().strip()
        if method not in ("cash", "bank"):
            raise HTTPException(status_code=400, detail="Payment method must be 'cash' or 'bank'")
        salary_payload["payment_method"] = method
        if method != "bank":
            salary_payload["bank_account_id"] = None

        db_salary = Salary(**salary_payload)
        db.add(db_salary)
        db.flush()

        if method == "bank":
            if not db_salary.bank_account_id:
                raise HTTPException(status_code=400, detail="Bank account is required for bank payment method")
            bank = db.query(BankAccount).filter(BankAccount.id == db_salary.bank_account_id).with_for_update().first()
            if not bank:
                raise HTTPException(status_code=404, detail="Bank account not found")
            bank.balance = round2(bank.balance) - amount
        else:
            cash = db.query(CashBalance).with_for_update().first()
            if not cash:
                cash = CashBalance(balance=Decimal('0.00'))
                db.add(cash)
                db.flush()
            cash.balance = round2(cash.balance) - amount

        ft = FinancialTransaction(
            date=db_salary.payment_date or datetime.now(),
            account_type=method,
            bank_account_id=db_salary.bank_account_id if method == "bank" else None,
            transaction_type="salary",
            entry_side="debit",
            amount=amount,
            description=f"Salary payment to {db_employee.name} for {db_salary.month}".strip(),
            notes=db_salary.notes,
            reference_id=db_salary.id,
            reference_type="salary"
        )
        db.add(ft)

        db.commit()
        db.refresh(db_salary)
        return serialize_salary(db_salary)
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Failed to record salary payment: {str(e)}")

@router.put("/salaries/{id}", dependencies=[Depends(require_admin)])
def update_salary(id: int, salary: SalaryUpdate, db: Session = Depends(get_db)):
    try:
        db_salary = db.query(Salary).filter(Salary.id == id).with_for_update().first()
        if not db_salary:
            raise HTTPException(status_code=404, detail="Salary payment not found")

        update_data = salary.model_dump(exclude_unset=True)

        # 1. Resolve and validate target employee
        new_employee_id = update_data.get("employee_id", db_salary.employee_id)
        if new_employee_id is None:
            new_employee_id = db_salary.employee_id
        db_employee = db.query(Employee).filter(Employee.id == new_employee_id).first()
        if not db_employee:
            raise HTTPException(status_code=404, detail="Employee not found")

        # 2. Resolve and validate amount, payment method, and bank account
        old_amount = round2(db_salary.amount)
        old_method = (db_salary.payment_method or "cash").lower().strip()
        old_bank_id = db_salary.bank_account_id

        new_amount = round2(salary.amount) if salary.amount is not None else old_amount
        if new_amount <= 0:
            raise HTTPException(status_code=400, detail="Salary amount must be greater than zero")

        new_method = (salary.payment_method or old_method).lower().strip()
        if new_method not in ("cash", "bank"):
            raise HTTPException(status_code=400, detail="Payment method must be 'cash' or 'bank'")

        if new_method == "bank":
            if "bank_account_id" in update_data:
                new_bank_id = update_data["bank_account_id"]
            else:
                new_bank_id = old_bank_id
            if not new_bank_id:
                raise HTTPException(status_code=400, detail="Bank account is required for bank payment method")
        else:
            new_bank_id = None

        # 3. Resolve and validate payment_date and month
        new_payment_date = db_salary.payment_date
        if "payment_date" in update_data and update_data["payment_date"] is not None:
            raw_pd = update_data["payment_date"]
            if isinstance(raw_pd, datetime):
                new_payment_date = raw_pd
            elif isinstance(raw_pd, str) and raw_pd.strip():
                try:
                    new_payment_date = datetime.strptime(raw_pd.strip()[:10], "%Y-%m-%d")
                except Exception:
                    raise HTTPException(status_code=400, detail="Invalid payment date format. Expected YYYY-MM-DD.")
            else:
                raise HTTPException(status_code=400, detail="Payment date cannot be empty")

        if "month" in update_data and update_data["month"]:
            month_str = str(update_data["month"]).strip()
        elif "payment_date" in update_data and new_payment_date is not None:
            month_str = new_payment_date.strftime("%B %Y")
        else:
            month_str = db_salary.month

        # 4. Only adjust cash/bank balances if financial fields changed
        financial_changed = (
            new_amount != old_amount
            or new_method != old_method
            or new_bank_id != old_bank_id
        )
        if financial_changed:
            # Revert old drawer / bank balance deduction
            if old_method == "bank" and old_bank_id:
                old_bank = db.query(BankAccount).filter(BankAccount.id == old_bank_id).with_for_update().first()
                if old_bank:
                    old_bank.balance = round2(old_bank.balance) + old_amount
            else:
                cash = db.query(CashBalance).with_for_update().first()
                if cash:
                    cash.balance = round2(cash.balance) + old_amount

            # Apply new deduction
            if new_method == "bank":
                new_bank = db.query(BankAccount).filter(BankAccount.id == new_bank_id).with_for_update().first()
                if not new_bank:
                    raise HTTPException(status_code=404, detail="Bank account not found")
                new_bank.balance = round2(new_bank.balance) - new_amount
            else:
                cash = db.query(CashBalance).with_for_update().first()
                if not cash:
                    cash = CashBalance(balance=Decimal('0.00'))
                    db.add(cash)
                    db.flush()
                cash.balance = round2(cash.balance) - new_amount

        # 5. Update Salary record fields
        db_salary.employee_id = new_employee_id
        db_salary.month = month_str
        db_salary.amount = new_amount
        db_salary.payment_date = new_payment_date
        db_salary.payment_method = new_method
        db_salary.bank_account_id = new_bank_id
        if "notes" in update_data:
            db_salary.notes = update_data["notes"]
        if "status" in update_data and update_data["status"]:
            db_salary.status = update_data["status"]

        # 6. Update linked FinancialTransaction (never duplicate)
        ft = db.query(FinancialTransaction).filter(
            FinancialTransaction.reference_id == db_salary.id,
            FinancialTransaction.reference_type == "salary"
        ).first()
        emp_name = db_employee.name if db_employee else f"Employee #{db_salary.employee_id}"
        if ft:
            ft.amount = new_amount
            ft.account_type = new_method
            ft.bank_account_id = new_bank_id
            ft.date = new_payment_date
            ft.description = f"Salary payment to {emp_name} for {month_str}".strip()
            ft.notes = db_salary.notes

        db.commit()
        db.refresh(db_salary)
        return serialize_salary(db_salary)
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Failed to update salary payment: {str(e)}")


@router.delete("/salaries/{id}", dependencies=[Depends(require_admin)])
def delete_salary(
    id: int,
    request: Request = None,
    current_user: AuthUser = Depends(require_admin),
    db: Session = Depends(get_db),
):
    from backend.security.audit import record_audit_log
    from backend.api.auth import get_client_ip
    try:
        db_salary = db.query(Salary).filter(Salary.id == id).with_for_update().first()
        if not db_salary:
            raise HTTPException(status_code=404, detail="Salary payment not found")

        amount = round2(db_salary.amount)
        method = (db_salary.payment_method or "cash").lower().strip()
        if method == "bank" and db_salary.bank_account_id:
            bank = db.query(BankAccount).filter(BankAccount.id == db_salary.bank_account_id).with_for_update().first()
            if bank:
                bank.balance = round2(bank.balance) + amount
        else:
            cash = db.query(CashBalance).with_for_update().first()
            if cash:
                cash.balance = round2(cash.balance) + amount

        db.query(FinancialTransaction).filter(
            FinancialTransaction.reference_id == db_salary.id,
            FinancialTransaction.reference_type == "salary",
        ).delete()

        record_audit_log(
            db=db,
            operation_type="DELETE",
            record_type="salary",
            record_id=id,
            acting_user=current_user,
            financial_impact=float(amount),
            previous_state={"employee_id": db_salary.employee_id, "month": db_salary.month, "amount": float(amount)},
            client_ip=get_client_ip(request) if request else None,
        )

        db.delete(db_salary)
        db.commit()
        return {"ok": True, "message": "Salary payment deleted and balance restored"}
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Failed to delete salary payment: {str(e)}")
