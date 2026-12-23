import logging
from fastapi import APIRouter, Depends, HTTPException, Query, Response, Request
from sqlalchemy import cast, String, or_, and_, asc, desc
from sqlalchemy.orm import Session
from sqlalchemy.sql import func
from decimal import Decimal, ROUND_HALF_UP
from typing import List, Optional, Dict, Any

import math
from datetime import datetime, date, timedelta, timezone

from backend.database import get_db
from backend import models, schemas
from backend.api.auth import require_admin, get_current_user, require_current_user
from backend.security.audit import record_audit_log
from backend.services.financial_service import record_inventory_movement
from sqlalchemy.orm import selectinload, joinedload

logger = logging.getLogger(__name__)

def round2(value):
    if value is None:
        return Decimal('0.00')
    return Decimal(str(value)).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)

router = APIRouter()

# --- Sales ---

def serialize_sale(s: models.Sale) -> Dict[str, Any]:
    # Defensively consolidate items by item_id to avoid any duplicate line items
    consolidated: Dict[int, Dict[str, Any]] = {}
    for it in (s.items or []):
        iid = it.item_id
        if iid in consolidated:
            entry = consolidated[iid]
            entry["quantity"] += float(it.quantity or 0)
            entry["total"] += float(it.total or 0)
        else:
            item_obj = {
                "id": it.item.id if it.item else it.item_id,
                "name": it.item.name if it.item else "",
                "nameUrdu": (it.item.name_urdu or "") if it.item else "",
                "name_urdu": (it.item.name_urdu or "") if it.item else "",
                "primaryUnit": it.item.primary_unit if it.item else "unit",
                "primary_unit": it.item.primary_unit if it.item else "unit",
                "secondaryUnit": it.item.secondary_unit if it.item else "piece",
                "secondary_unit": it.item.secondary_unit if it.item else "piece",
                "unitsInPrimary": it.item.units_in_primary if it.item else 1,
                "units_in_primary": it.item.units_in_primary if it.item else 1,
                "costPrice": float(it.cost or (it.item.cost_price if it.item else 0) or 0),
                "cost_price": float(it.cost or (it.item.cost_price if it.item else 0) or 0),
            } if it.item else None

            consolidated[iid] = {
                "id": it.id,
                "itemId": it.item_id,
                "item_id": it.item_id,
                "quantity": float(it.quantity or 0),
                "rate": float(it.rate or 0),
                "cost": float(it.cost or 0),
                "total": float(it.total or 0),
                "itemName": it.item.name if it.item else "",
                "item_name": it.item.name if it.item else "",
                "itemNameUrdu": (it.item.name_urdu or "") if it.item else "",
                "item_name_urdu": (it.item.name_urdu or "") if it.item else "",
                "nameUrdu": (it.item.name_urdu or "") if it.item else "",
                "name_urdu": (it.item.name_urdu or "") if it.item else "",
                "item": item_obj,
            }
    items_data = list(consolidated.values())

    cust_data = {
        "id": s.customer.id,
        "name": s.customer.name,
        "phone": s.customer.phone or "",
        "address": s.customer.address or "",
        "pendingBalance": float(s.customer.pending_balance or 0),
        "pending_balance": float(s.customer.pending_balance or 0),
    } if s.customer else None

    vendor_data = {
        "id": s.vendor.id,
        "name": s.vendor.name,
        "contact": s.vendor.contact or "",
        "address": s.vendor.address or "",
        "pendingBalance": float(s.vendor.pending_balance or 0),
        "pending_balance": float(s.vendor.pending_balance or 0),
    } if s.vendor else None

    bank_data = {
        "id": s.bank_account.id,
        "name": s.bank_account.bank_name,
        "bankName": s.bank_account.bank_name,
        "bank_name": s.bank_account.bank_name,
        "accountNumber": s.bank_account.account_number,
        "account_number": s.bank_account.account_number,
    } if s.bank_account else None

    total_amt = float(s.total_amount or 0)
    discount_amt = float(s.discount or 0)
    paid_amt = float(s.paid_amount or 0)
    bank_paid_amt = float(s.bank_paid or 0)
    cash_paid_amt = max(0.0, paid_amt - bank_paid_amt)
    customer_name = s.customer.name if s.customer else (s.vendor.name if s.vendor else "Walk-in Customer")

    payment_method = s.payment_method or ("split" if (bank_paid_amt > 0 and cash_paid_amt > 0) else ("bank" if bank_paid_amt > 0 else "cash"))

    returns_list = getattr(s, "returns", []) or []
    returned_amount = sum(float(r.total_amount or 0) for r in returns_list)
    total_qty_sold = sum(float(it.quantity or 0) for it in getattr(s, "items", []))
    total_qty_returned = sum(float(it.quantity or 0) for r in returns_list for it in getattr(r, "items", []))

    if total_qty_returned == 0 and returned_amount == 0:
        return_status = "Completed"
    elif total_qty_returned >= total_qty_sold or (total_amt > 0 and returned_amount >= total_amt):
        return_status = "Returned"
    else:
        return_status = "Partially Returned"

    return {
        "id": s.id,
        "receiptNumber": s.id,
        "receipt_number": s.id,
        "date": s.date.isoformat() if s.date else None,
        "customerId": s.customer_id,
        "customer_id": s.customer_id,
        "vendorId": s.vendor_id,
        "vendor_id": s.vendor_id,
        "customerName": customer_name,
        "customer_name": customer_name,
        "customer": cust_data,
        "vendor": vendor_data,
        "totalAmount": total_amt,
        "total_amount": total_amt,
        "discount": discount_amt,
        "netAmount": max(0.0, total_amt - discount_amt),
        "net_amount": max(0.0, total_amt - discount_amt),
        "paidAmount": paid_amt,
        "paid_amount": paid_amt,
        "bankPaid": bank_paid_amt,
        "bank_paid": bank_paid_amt,
        "cashPaid": cash_paid_amt,
        "cash_paid": cash_paid_amt,
        "paymentMethod": payment_method,
        "payment_method": payment_method,
        "bankAccountId": s.bank_account_id,
        "bank_account_id": s.bank_account_id,
        "bankAccount": bank_data,
        "bank_account": bank_data,
        "items": items_data,
        "returnStatus": return_status,
        "returnedAmount": returned_amount,
        "isReturned": return_status == "Returned",
        "isPartiallyReturned": return_status == "Partially Returned",
        "_entryType": "sale"
    }


@router.post("/sales")
def create_sale(
    sale: schemas.SaleCreate,
    request: Request = None,
    current_user: models.AuthUser = Depends(require_current_user),
    db: Session = Depends(get_db),
):
    from backend.services.financial_service import (
        d2, validate_positive, validate_non_negative, lock_cash_balance,
        lock_bank_account, record_inventory_movement, check_idempotency, save_idempotency,
    )
    try:
        uid = current_user.id if current_user else None
        idem_key, req_hash, cached = check_idempotency(db, request, uid, "POST:/api/sales", sale.model_dump())
        if cached is not None:
            return cached

        if not sale.items:
            raise HTTPException(status_code=400, detail="Sale must contain at least one item.")

        total_amount = Decimal("0.00")
        for item in sale.items:
            q = validate_positive(item.quantity, "Item quantity")
            r = validate_non_negative(item.rate, "Item rate")
            total_amount += d2(q * r)

        discount_val = validate_non_negative(sale.discount or 0, "Discount")
        net_sale_total = max(Decimal("0.00"), total_amount - discount_val)
        paid_amount = validate_non_negative(sale.paid_amount or 0, "Paid amount")
        bank_paid = validate_non_negative(sale.bank_paid or 0, "Bank paid")
        if bank_paid > paid_amount:
            raise HTTPException(status_code=400, detail="bank_paid cannot exceed paid_amount.")

        raw_cash_paid = paid_amount - bank_paid
        req_method = str(sale.payment_method or "").strip().lower()
        if req_method in ["cash", "bank", "split"]:
            payment_method = req_method
        elif bank_paid > 0 and raw_cash_paid > 0:
            payment_method = "split"
        elif bank_paid > 0:
            payment_method = "bank"
        else:
            payment_method = "cash"

        bank = lock_bank_account(db, sale.bank_account_id, required=(bank_paid > 0))

        customer = None
        if sale.customer_id:
            customer = db.query(models.Customer).filter(models.Customer.id == sale.customer_id).with_for_update().first()
            if not customer:
                raise HTTPException(status_code=400, detail="Customer not found")

        vendor = None
        if sale.vendor_id:
            vendor = db.query(models.Vendor).filter(models.Vendor.id == sale.vendor_id).with_for_update().first()
            if not vendor:
                raise HTTPException(status_code=400, detail="Vendor not found")

        # Walk-in customers cannot leave an unpaid credit balance; excess cash is returned as change
        if customer is None and vendor is None:
            if paid_amount < net_sale_total:
                raise HTTPException(status_code=400, detail="Walk-in customers cannot have unpaid credit balances.")
            effective_paid = net_sale_total
            cash_paid = max(Decimal("0.00"), effective_paid - bank_paid)
        else:
            effective_paid = paid_amount
            cash_paid = raw_cash_paid

        current_now = datetime.now().astimezone()
        sale_datetime = current_now
        if sale.date:
            if isinstance(sale.date, datetime):
                if sale.date.hour == 0 and sale.date.minute == 0 and sale.date.second == 0:
                    sale_datetime = datetime.combine(sale.date.date(), current_now.timetz())
                elif sale.date.tzinfo is None:
                    sale_datetime = sale.date.replace(tzinfo=current_now.tzinfo)
                else:
                    sale_datetime = sale.date
            elif isinstance(sale.date, date):
                if sale.date == current_now.date():
                    sale_datetime = current_now
                else:
                    sale_datetime = datetime.combine(sale.date, current_now.timetz())

        discount_val = round2(sale.discount or 0)
        net_sale_total = max(Decimal('0'), total_amount - discount_val)
        db_sale = models.Sale(
            customer_id=sale.customer_id,
            vendor_id=sale.vendor_id,
            total_amount=total_amount,
            discount=discount_val,
            paid_amount=effective_paid,
            bank_paid=bank_paid,
            payment_method=payment_method,
            bank_account_id=sale.bank_account_id if bank_paid > 0 else None,
            date=sale_datetime
        )
        db.add(db_sale)
        db.flush()
        
        # Sort line items deterministically by item_id to prevent database deadlocks under concurrency (PERF-02)
        sorted_sale_items = sorted(sale.items, key=lambda x: x.item_id)
        for si in sorted_sale_items:
            db_item = db.query(models.Item).filter(models.Item.id == si.item_id, models.Item.is_active == True).with_for_update().first()
            if not db_item:
                raise HTTPException(status_code=400, detail=f"Item {si.item_id} not found or inactive")
            
            qty = round2(si.quantity)
            rate = round2(si.rate)
            cost = db_item.cost_price or 0
            
            # Deduct stock unconditionally, supporting negative inventory, and record movement
            record_inventory_movement(
                db=db,
                item=db_item,
                quantity_delta=-qty,
                movement_type="SALE",
                reference_type="sale",
                reference_id=db_sale.id,
                user_id=uid,
            )

            db_sale_item = models.SaleItem(
                sale_id=db_sale.id,
                item_id=si.item_id,
                quantity=qty,
                rate=rate,
                cost=cost,
                total=d2(qty * rate)
            )
            db.add(db_sale_item)

        remaining = net_sale_total - effective_paid
        if customer:
            customer.pending_balance += remaining
            customer.last_visit = sale_datetime
        if vendor:
            # Sale to vendor provides goods to vendor, reducing payable owed to vendor
            vendor.pending_balance -= remaining
            vendor.last_visit = sale_datetime

        if cash_paid > 0:
            cash = lock_cash_balance(db)
            cash.balance = d2(cash.balance) + cash_paid

            cash_desc = f"Sale #{db_sale.id} (Split - Cash)" if payment_method == "split" else f"Sale #{db_sale.id}"
            ft = models.FinancialTransaction(
                account_type="cash",
                transaction_type="sale",
                entry_side="debit",
                amount=cash_paid,
                description=cash_desc,
                reference_id=db_sale.id,
                reference_type="sale",
                customer_id=sale.customer_id,
                vendor_id=sale.vendor_id
            )
            db.add(ft)

        if bank_paid > 0:
            bank.balance = d2(bank.balance) + bank_paid

            bank_desc = f"Sale #{db_sale.id} (Split - Bank Transfer)" if payment_method == "split" else f"Sale #{db_sale.id}"
            ft = models.FinancialTransaction(
                account_type="bank",
                bank_account_id=bank.id,
                transaction_type="sale",
                entry_side="debit",
                amount=bank_paid,
                description=bank_desc,
                reference_id=db_sale.id,
                reference_type="sale",
                customer_id=sale.customer_id,
                vendor_id=sale.vendor_id
            )
            db.add(ft)

        db.flush()
        result = serialize_sale(db_sale)
        save_idempotency(db, idem_key, req_hash, uid, "POST:/api/sales", 200, result)
        db.commit()
        db.refresh(db_sale)
        return result

    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        db.rollback()
        logger.error(f"Failed to create sale due to unexpected error: {str(e)}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"Failed to process sale transaction: {str(e)}")

@router.get("/sales")
def get_sales(
    limit: Optional[int] = Query(None, ge=1, le=1000),
    offset: int = Query(0, ge=0),
    start_date: Optional[str] = Query(None),
    end_date: Optional[str] = Query(None),
    startDate: Optional[str] = Query(None),
    endDate: Optional[str] = Query(None),
    receipt_number: Optional[str] = Query(None, alias="receiptNumber"),
    include_returns: bool = Query(True),
    db: Session = Depends(get_db),
    response: Response = None
):
    start_str = start_date if isinstance(start_date, str) else (startDate if isinstance(startDate, str) else None)
    end_str = end_date if isinstance(end_date, str) else (endDate if isinstance(endDate, str) else None)
    r_num = receipt_number.strip() if isinstance(receipt_number, str) else ""

    now_local = datetime.now()
    if start_str:
        try:
            start_val = datetime.strptime(str(start_str)[:10], "%Y-%m-%d").replace(hour=0, minute=0, second=0, microsecond=0)
        except Exception:
            start_val = (now_local - timedelta(days=30)).replace(hour=0, minute=0, second=0, microsecond=0)
    else:
        start_val = (now_local - timedelta(days=30)).replace(hour=0, minute=0, second=0, microsecond=0)

    if end_str:
        try:
            end_val = datetime.strptime(str(end_str)[:10], "%Y-%m-%d").replace(hour=23, minute=59, second=59, microsecond=999999)
        except Exception:
            end_val = now_local.replace(hour=23, minute=59, second=59, microsecond=999999)
    else:
        end_val = now_local.replace(hour=23, minute=59, second=59, microsecond=999999)

    sales_query = db.query(models.Sale).options(
        joinedload(models.Sale.customer),
        joinedload(models.Sale.vendor),
        joinedload(models.Sale.bank_account),
        selectinload(models.Sale.items).joinedload(models.SaleItem.item),
        selectinload(models.Sale.returns).selectinload(models.SaleReturn.items)
    )
    if start_str or not r_num:
        sales_query = sales_query.filter(models.Sale.date >= start_val)
    if end_str or not r_num:
        sales_query = sales_query.filter(models.Sale.date <= end_val)

    if r_num:
        if r_num.isdigit():
            sales_query = sales_query.filter(models.Sale.id == int(r_num))
        else:
            sales_query = sales_query.filter(cast(models.Sale.id, String).ilike(f"%{r_num}%"))

    try:
        offset_int = int(offset) if offset is not None and not hasattr(offset, "default") else 0
    except (ValueError, TypeError):
        offset_int = 0

    try:
        limit_int = int(limit) if limit is not None and not hasattr(limit, "default") else None
    except (ValueError, TypeError):
        limit_int = None

    total_sales_count = 0
    total_returns_count = 0

    if not include_returns:
        total = sales_query.count()
        sales_page_query = sales_query.order_by(models.Sale.date.desc(), models.Sale.id.desc())
        if offset_int > 0:
            sales_page_query = sales_page_query.offset(offset_int)
        if limit_int is not None:
            sales_page_query = sales_page_query.limit(limit_int)
        sales = sales_page_query.all()
        results = [serialize_sale(s) for s in sales]
    else:
        # Bounded DB fetch: apply order_by FIRST, then limit to eliminate query ordering bug (API-01) & unbounded memory loads (PERF-01)
        total_sales_count = sales_query.count()
        sales_query = sales_query.order_by(models.Sale.date.desc(), models.Sale.id.desc())
        if limit_int is not None:
            sales_query = sales_query.limit(offset_int + limit_int)
        sales = sales_query.all()
        results = [serialize_sale(s) for s in sales]

    if include_returns:
        returns_query = db.query(models.SaleReturn).options(
            joinedload(models.SaleReturn.customer),
            selectinload(models.SaleReturn.items).joinedload(models.SaleReturnItem.item)
        )
        if start_str or not r_num:
            returns_query = returns_query.filter(models.SaleReturn.date >= start_val)
        if end_str or not r_num:
            returns_query = returns_query.filter(models.SaleReturn.date <= end_val)
        if r_num:
            if r_num.isdigit():
                returns_query = returns_query.filter(models.SaleReturn.id == int(r_num))
            else:
                returns_query = returns_query.filter(cast(models.SaleReturn.id, String).ilike(f"%{r_num}%"))

        total_returns_count = returns_query.count()
        returns_query = returns_query.order_by(models.SaleReturn.date.desc(), models.SaleReturn.id.desc())
        if limit_int is not None:
            returns_query = returns_query.limit(offset_int + limit_int)
        returns = returns_query.all()
        for r in returns:
            r_items = []
            for it in r.items:
                r_items.append({
                    "id": it.id,
                    "itemId": it.item_id,
                    "item_id": it.item_id,
                    "quantity": float(it.quantity or 0),
                    "rate": float(it.rate or 0),
                    "cost": 0.0,
                    "total": float(it.total or 0),
                    "itemName": it.item.name if it.item else "",
                    "item_name": it.item.name if it.item else "",
                    "item": {
                        "id": it.item.id if it.item else it.item_id,
                        "name": it.item.name if it.item else "",
                        "nameUrdu": (it.item.name_urdu or "") if it.item else "",
                        "name_urdu": (it.item.name_urdu or "") if it.item else "",
                        "primaryUnit": it.item.primary_unit if it.item else "unit",
                        "secondaryUnit": it.item.secondary_unit if it.item else "piece",
                        "unitsInPrimary": it.item.units_in_primary if it.item else 1,
                    } if it.item else None
                })

            cust_data = {
                "id": r.customer.id,
                "name": r.customer.name,
                "phone": r.customer.phone or "",
                "address": r.customer.address or "",
                "pendingBalance": float(r.customer.pending_balance or 0),
                "pending_balance": float(r.customer.pending_balance or 0),
            } if r.customer else None

            amt = float(r.total_amount or 0)
            c_name = r.customer.name if r.customer else "Walk-in"
            results.append({
                "id": r.id,
                "receiptNumber": r.id,
                "receipt_number": r.id,
                "saleId": r.sale_id,
                "sale_id": r.sale_id,
                "date": r.date.isoformat() if r.date else None,
                "customerId": r.customer_id,
                "customer_id": r.customer_id,
                "customerName": c_name,
                "customer_name": c_name,
                "customer": cust_data,
                "vendor": None,
                "totalAmount": amt,
                "total_amount": amt,
                "paidAmount": amt,
                "paid_amount": amt,
                "paymentMethod": "cash",
                "payment_method": "cash",
                "bankAccountId": None,
                "bank_account_id": None,
                "bankAccount": None,
                "bank_account": None,
                "items": r_items,
                "notes": r.notes or "",
                "_entryType": "sale_return"
            })

    # Sort combined results by date descending, then id descending
    results.sort(key=lambda x: (x.get("date") or "", x.get("id") or 0), reverse=True)

    try:
        offset_int = int(offset) if offset is not None and not hasattr(offset, "default") else 0
    except (ValueError, TypeError):
        offset_int = 0

    try:
        limit_int = int(limit) if limit is not None and not hasattr(limit, "default") else None
    except (ValueError, TypeError):
        limit_int = None

    total = (total_sales_count + total_returns_count) if include_returns else total
    if offset_int:
        results = results[offset_int:]
    if limit_int is not None:
        results = results[:limit_int]

    if response:
        response.headers["X-Total-Count"] = str(total)

    return {
        "items": results,
        "total": total,
        "limit": limit_int or total,
        "offset": offset_int
    }

@router.get("/last-sale-price/{customer_id}/{item_id}")
def get_last_sale_price_single(customer_id: int, item_id: int, db: Session = Depends(get_db)):
    """
    Retrieve the most recent rate and invoice details charged to a specific customer for a specific item.
    """
    row = (
        db.query(
            models.SaleItem.rate,
            models.Sale.id,
            models.Sale.date,
            models.Sale.total_amount,
            models.Sale.discount
        )
        .join(models.Sale, models.Sale.id == models.SaleItem.sale_id)
        .filter(
            models.Sale.customer_id == customer_id,
            models.SaleItem.item_id == item_id
        )
        .order_by(models.Sale.date.desc(), models.Sale.id.desc())
        .first()
    )
    if not row:
        return {"lastPrice": None, "rate": None, "details": None}

    gross_rate, inv_id, inv_date, total_amt, disc = row
    gross_rate = round2(gross_rate)
    total_amt = round2(total_amt)
    disc = round2(disc)
    if disc > 0 and total_amt > 0:
        ratio = min(Decimal('1'), disc / total_amt)
        eff_rate = round2(gross_rate * (Decimal('1') - ratio))
    else:
        eff_rate = gross_rate

    rate_val = float(eff_rate)
    details = {
        "rate": rate_val,
        "originalRate": float(gross_rate),
        "invoiceId": inv_id,
        "invoiceNumber": f"INV-{inv_id:04d}",
        "invoiceDate": inv_date.strftime("%Y-%m-%d") if inv_date else None,
        "invoiceDateFormatted": inv_date.strftime("%d-%m-%Y") if inv_date else None,
        "discount": float(disc)
    }
    return {
        "lastPrice": rate_val,
        "rate": rate_val,
        "details": details
    }

@router.get("/last-sale-price/{customer_id}")
def get_last_sale_prices_bulk(
    customer_id: int,
    item_ids: Optional[str] = Query(None, description="Optional comma-separated item IDs filter"),
    db: Session = Depends(get_db)
):
    """
    Retrieve all most-recent rates and invoice metadata for all items previously purchased by a specific customer.
    Returns:
    {
        "prices": { item_id: rate, ... },
        "details": { item_id: { "rate": ..., "originalRate": ..., "invoiceId": ..., "invoiceNumber": ..., "invoiceDate": ..., "invoiceDateFormatted": ... }, ... }
    }
    """
    query = (
        db.query(
            models.SaleItem.item_id,
            models.SaleItem.rate,
            models.Sale.id,
            models.Sale.date,
            models.Sale.total_amount,
            models.Sale.discount
        )
        .join(models.Sale, models.Sale.id == models.SaleItem.sale_id)
        .filter(models.Sale.customer_id == customer_id)
    )

    if item_ids:
        try:
            parsed_ids = [int(x.strip()) for x in item_ids.split(",") if x.strip().isdigit()]
            if parsed_ids:
                query = query.filter(models.SaleItem.item_id.in_(parsed_ids))
        except Exception:
            pass

    bulk = (
        query
        .distinct(models.SaleItem.item_id)
        .order_by(models.SaleItem.item_id, models.Sale.date.desc(), models.Sale.id.desc())
        .all()
    )

    prices = {}
    details = {}
    for row in bulk:
        item_id, gross_rate, inv_id, inv_date, total_amt, disc = row
        gross_rate = round2(gross_rate)
        total_amt = round2(total_amt)
        disc = round2(disc)
        if disc > 0 and total_amt > 0:
            ratio = min(Decimal('1'), disc / total_amt)
            eff_rate = round2(gross_rate * (Decimal('1') - ratio))
        else:
            eff_rate = gross_rate

        rate_val = float(eff_rate)
        prices[item_id] = rate_val
        details[item_id] = {
            "rate": rate_val,
            "originalRate": float(gross_rate),
            "invoiceId": inv_id,
            "invoiceNumber": f"INV-{inv_id:04d}",
            "invoiceDate": inv_date.strftime("%Y-%m-%d") if inv_date else None,
            "invoiceDateFormatted": inv_date.strftime("%d-%m-%Y") if inv_date else None,
            "discount": float(disc)
        }

    return {"prices": prices, "details": details}

def _parse_date_range(start_str: Optional[str], end_str: Optional[str]):
    now_local = datetime.now().astimezone()
    local_tz = now_local.tzinfo
    if start_str:
        try:
            start_val = datetime.strptime(str(start_str)[:10], "%Y-%m-%d").replace(hour=0, minute=0, second=0, microsecond=0, tzinfo=local_tz)
        except Exception:
            start_val = (now_local - timedelta(days=30)).replace(hour=0, minute=0, second=0, microsecond=0)
    else:
        start_val = (now_local - timedelta(days=30)).replace(hour=0, minute=0, second=0, microsecond=0)

    if end_str:
        try:
            end_val = datetime.strptime(str(end_str)[:10], "%Y-%m-%d").replace(hour=23, minute=59, second=59, microsecond=999999, tzinfo=local_tz)
        except Exception:
            end_val = now_local.replace(hour=23, minute=59, second=59, microsecond=999999)
    else:
        end_val = now_local.replace(hour=23, minute=59, second=59, microsecond=999999)
    return start_val, end_val


def _serialize_sale_summary(s: models.Sale, item_count: int = 0) -> Dict[str, Any]:
    """Slim camelCase summary for Sale History table (line items fetched on demand when expanded/printed)."""
    total_amt = float(s.total_amount or 0)
    discount_amt = float(s.discount or 0)
    paid_amt = float(s.paid_amount or 0)
    bank_paid_amt = float(s.bank_paid or 0)
    cash_paid_amt = max(0.0, paid_amt - bank_paid_amt)
    customer_name = s.customer.name if s.customer else (s.vendor.name if s.vendor else "Walk-in Customer")
    payment_method = s.payment_method or (
        "split" if (bank_paid_amt > 0 and cash_paid_amt > 0) else ("bank" if bank_paid_amt > 0 else "cash")
    )
    return {
        "id": s.id,
        "receiptNumber": s.id,
        "date": s.date.isoformat() if s.date else None,
        "customerId": s.customer_id,
        "vendorId": s.vendor_id,
        "customerName": customer_name,
        "customer": {"id": s.customer.id, "name": s.customer.name, "phone": s.customer.phone or ""} if s.customer else None,
        "vendor": {"id": s.vendor.id, "name": s.vendor.name, "contact": s.vendor.contact or ""} if s.vendor else None,
        "totalAmount": total_amt,
        "discount": discount_amt,
        "netAmount": max(0.0, total_amt - discount_amt),
        "paidAmount": paid_amt,
        "bankPaid": bank_paid_amt,
        "cashPaid": cash_paid_amt,
        "paymentMethod": payment_method,
        "bankAccountId": s.bank_account_id,
        "bankAccount": {"id": s.bank_account.id, "bankName": s.bank_account.bank_name} if s.bank_account else None,
        "itemCount": item_count,
        "items": [],
        "_entryType": "sale",
    }


def _serialize_sale_return_summary(r: models.SaleReturn, item_count: int = 0) -> Dict[str, Any]:
    amt = float(r.total_amount or 0)
    c_paid = float(getattr(r, "cash_paid", 0) or 0)
    b_paid = float(getattr(r, "bank_paid", 0) or 0)
    ref_method = getattr(r, "refund_method", "credit") or "credit"
    if c_paid == 0 and b_paid == 0:
        if ref_method == "cash":
            c_paid = amt
        elif ref_method == "bank":
            b_paid = amt
    paid_amt = c_paid + b_paid
    c_name = r.customer.name if r.customer else (r.vendor.name if getattr(r, "vendor", None) else "Walk-in Customer")
    return {
        "id": r.id,
        "saleId": r.sale_id,
        "receiptNumber": f"SR-{r.id}",
        "date": r.date.isoformat() if r.date else None,
        "customerId": r.customer_id,
        "vendorId": getattr(r, "vendor_id", None),
        "customerName": c_name,
        "customer": {"id": r.customer.id, "name": r.customer.name, "phone": r.customer.phone or ""} if r.customer else None,
        "totalAmount": amt,
        "discount": 0.0,
        "netAmount": amt,
        "paidAmount": paid_amt,
        "bankPaid": b_paid,
        "cashPaid": c_paid,
        "paymentMethod": ref_method,
        "refundMethod": ref_method,
        "notes": r.notes or "",
        "itemCount": item_count,
        "items": [],
        "_entryType": "sale_return",
    }


@router.get("/sales/paginated")
def get_sales_paginated(
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    start_date: Optional[str] = Query(None),
    end_date: Optional[str] = Query(None),
    startDate: Optional[str] = Query(None),
    endDate: Optional[str] = Query(None),
    receipt_number: Optional[str] = Query(None, alias="receiptNumber"),
    search: Optional[str] = Query(None),
    sort_by: str = Query("date"),
    sort_dir: str = Query("desc"),
    include_returns: bool = Query(True),
    db: Session = Depends(get_db),
):
    start_str = start_date or startDate
    end_str = end_date or endDate
    start_val, end_val = _parse_date_range(start_str, end_str)
    r_num = (receipt_number or "").strip() if isinstance(receipt_number, str) else ""
    s_term = (search or "").strip() if isinstance(search, str) else ""

    sales_q = db.query(models.Sale)
    if start_str or not r_num:
        sales_q = sales_q.filter(models.Sale.date >= start_val)
    if end_str or not r_num:
        sales_q = sales_q.filter(models.Sale.date <= end_val)
    if r_num:
        if r_num.isdigit():
            sales_q = sales_q.filter(models.Sale.id == int(r_num))
        else:
            sales_q = sales_q.filter(cast(models.Sale.id, String).ilike(f"%{r_num}%"))
    if s_term:
        like_pat = f"%{s_term}%"
        sales_q = (
            sales_q
            .outerjoin(models.Customer, models.Sale.customer_id == models.Customer.id)
            .outerjoin(models.Vendor, models.Sale.vendor_id == models.Vendor.id)
        )
        conds = [models.Customer.name.ilike(like_pat), models.Vendor.name.ilike(like_pat)]
        if s_term.lower() in "walk-in":
            conds.append(and_(models.Sale.customer_id.is_(None), models.Sale.vendor_id.is_(None)))
        sales_q = sales_q.filter(or_(*conds))

    # Full-dataset SQL aggregate for sales
    s_agg = sales_q.with_entities(
        func.count(models.Sale.id),
        func.coalesce(func.sum(models.Sale.total_amount), 0),
        func.coalesce(func.sum(models.Sale.discount), 0),
        func.coalesce(func.sum(models.Sale.paid_amount), 0),
    ).one()
    total_sales_cnt = int(s_agg[0] or 0)
    sales_rev = float(s_agg[1] or 0)
    sales_disc = float(s_agg[2] or 0)
    sales_paid = float(s_agg[3] or 0)

    total_ret_cnt = 0
    ret_rev = 0.0
    ret_paid = 0.0
    returns_q = None
    if include_returns:
        returns_q = db.query(models.SaleReturn)
        if start_str or not r_num:
            returns_q = returns_q.filter(models.SaleReturn.date >= start_val)
        if end_str or not r_num:
            returns_q = returns_q.filter(models.SaleReturn.date <= end_val)
        if r_num:
            if r_num.isdigit():
                returns_q = returns_q.filter(models.SaleReturn.id == int(r_num))
            else:
                returns_q = returns_q.filter(cast(models.SaleReturn.id, String).ilike(f"%{r_num}%"))
        if s_term:
            like_pat = f"%{s_term}%"
            returns_q = (
                returns_q
                .outerjoin(models.Customer, models.SaleReturn.customer_id == models.Customer.id)
                .outerjoin(models.Vendor, models.SaleReturn.vendor_id == models.Vendor.id)
            )
            conds = [models.Customer.name.ilike(like_pat), models.Vendor.name.ilike(like_pat)]
            if s_term.lower() in "walk-in":
                conds.append(and_(models.SaleReturn.customer_id.is_(None), models.SaleReturn.vendor_id.is_(None)))
            returns_q = returns_q.filter(or_(*conds))

        r_agg = returns_q.with_entities(
            func.count(models.SaleReturn.id),
            func.coalesce(func.sum(models.SaleReturn.total_amount), 0),
            func.coalesce(func.sum(func.coalesce(models.SaleReturn.cash_paid, 0) + func.coalesce(models.SaleReturn.bank_paid, 0)), 0),
        ).one()
        total_ret_cnt = int(r_agg[0] or 0)
        ret_rev = float(r_agg[1] or 0)
        ret_paid = float(r_agg[2] or 0)

    total_all = total_sales_cnt + total_ret_cnt
    total_pages = max(1, (total_all + page_size - 1) // page_size)
    safe_page = min(page, total_pages)
    offset = (safe_page - 1) * page_size
    fetch_cap = offset + page_size

    is_asc = sort_dir.lower() == "asc"
    s_col = models.Sale.total_amount if sort_by == "total_amount" else (models.Sale.paid_amount if sort_by == "paid_amount" else models.Sale.date)
    s_order = asc(s_col) if is_asc else desc(s_col)
    s_id_order = asc(models.Sale.id) if is_asc else desc(models.Sale.id)

    sales_rows = (
        sales_q
        .options(joinedload(models.Sale.customer), joinedload(models.Sale.vendor), joinedload(models.Sale.bank_account))
        .order_by(s_order, s_id_order)
        .limit(fetch_cap)
        .all()
    )
    combined = [_serialize_sale_summary(s) for s in sales_rows]

    if include_returns and returns_q is not None and total_ret_cnt > 0:
        r_col = models.SaleReturn.total_amount if sort_by == "total_amount" else models.SaleReturn.date
        r_order = asc(r_col) if is_asc else desc(r_col)
        r_id_order = asc(models.SaleReturn.id) if is_asc else desc(models.SaleReturn.id)
        ret_rows = (
            returns_q
            .options(joinedload(models.SaleReturn.customer), joinedload(models.SaleReturn.vendor))
            .order_by(r_order, r_id_order)
            .limit(fetch_cap)
            .all()
        )
        combined.extend([_serialize_sale_return_summary(r) for r in ret_rows])

    sort_key_fn = (
        (lambda x: (x["totalAmount"], x["id"])) if sort_by == "total_amount"
        else ((lambda x: (x["paidAmount"], x["id"])) if sort_by == "paid_amount"
              else (lambda x: (x["date"] or "", x["id"])))
    )
    combined.sort(key=sort_key_fn, reverse=not is_asc)
    page_items = combined[offset:offset + page_size]

    total_revenue = sales_rev - ret_rev
    total_discounts = sales_disc
    total_received = sales_paid - ret_paid
    total_net_revenue = max(0.0, total_revenue - total_discounts)
    total_pending = max(0.0, total_net_revenue - total_received)

    return {
        "items": page_items,
        "pagination": {
            "page": safe_page,
            "pageSize": page_size,
            "total": total_all,
            "totalPages": total_pages,
        },
        "summary": {
            "totalRecords": total_all,
            "totalRevenue": total_revenue,
            "totalDiscounts": total_discounts,
            "totalReceived": total_received,
            "totalNetRevenue": total_net_revenue,
            "totalPending": total_pending,
        },
    }


@router.get("/sales/{sale_id}")
def get_sale(sale_id: int, db: Session = Depends(get_db)):
    sale = db.query(models.Sale).filter(models.Sale.id == sale_id).first()
    if not sale:
        raise HTTPException(status_code=404, detail="Sale not found")
    return serialize_sale(sale)

@router.put("/sales/{sale_id}", dependencies=[Depends(require_admin)])
def update_sale(sale_id: int, data: Dict[str, Any], db: Session = Depends(get_db)):
    try:
        db_sale = db.query(models.Sale).filter(models.Sale.id == sale_id).with_for_update().first()
        if not db_sale:
            raise HTTPException(status_code=404, detail="Sale not found")

        old_total = round2(db_sale.total_amount)
        old_discount = round2(db_sale.discount or 0)
        old_paid = round2(db_sale.paid_amount)
        old_remaining = (old_total - old_discount) - old_paid

        # If customer or vendor had a balance, revert previous remaining
        if db_sale.customer_id:
            cust = db.query(models.Customer).filter(models.Customer.id == db_sale.customer_id).with_for_update().first()
            if cust:
                cust.pending_balance = round2(cust.pending_balance) - old_remaining
        if db_sale.vendor_id:
            vend = db.query(models.Vendor).filter(models.Vendor.id == db_sale.vendor_id).with_for_update().first()
            if vend:
                vend.pending_balance = round2(vend.pending_balance) + old_remaining

        # Revert item stock (sorted to prevent deadlocks)
        sorted_old_items = sorted(db_sale.items, key=lambda x: x.item_id)
        for old_item in sorted_old_items:
            it = db.query(models.Item).filter(models.Item.id == old_item.item_id).with_for_update().first()
            if it:
                record_inventory_movement(
                    db, it, round2(old_item.quantity),
                    movement_type="SALE_UPDATE_REVERT",
                    reference_type="sale",
                    reference_id=sale_id,
                    notes=f"Revert stock on Sale #{sale_id} update",
                )

        # Delete old items explicitly to prevent NULL sale_id update
        for old_item in list(db_sale.items):
            db.delete(old_item)
        db_sale.items = []
        db.flush()

        # Consolidate new items by item_id to guarantee no duplicates
        consolidated_items = {}
        for si in (data.get("items") or []):
            raw_id = si.get("itemId") or si.get("item_id")
            if not raw_id:
                continue
            iid = int(raw_id)
            qty = round2(si.get("quantity") or 0)
            rate = round2(si.get("rate") or 0)
            if iid in consolidated_items:
                consolidated_items[iid]["quantity"] += qty
                consolidated_items[iid]["rate"] = rate
            else:
                consolidated_items[iid] = {"quantity": qty, "rate": rate}

        sorted_item_ids = sorted(consolidated_items.keys())
        new_total = Decimal('0')
        for item_id in sorted_item_ids:
            item_info = consolidated_items[item_id]
            qty = item_info["quantity"]
            rate = item_info["rate"]
            line_total = qty * rate
            new_total += line_total

            db_item = db.query(models.Item).filter(models.Item.id == item_id).with_for_update().first()
            if not db_item:
                raise HTTPException(status_code=400, detail=f"Item {item_id} not found")
            # Deduct stock unconditionally, supporting negative inventory
            record_inventory_movement(
                db, db_item, -qty,
                movement_type="SALE_UPDATE",
                reference_type="sale",
                reference_id=sale_id,
                notes=f"Updated Sale #{sale_id}",
            )

            new_sale_item = models.SaleItem(
                sale_id=sale_id,
                item_id=item_id,
                quantity=qty,
                rate=rate,
                cost=db_item.cost_price or 0,
                total=line_total
            )
            db.add(new_sale_item)

        new_paid = round2(data.get("paidAmount") or data.get("paid_amount") or data.get("cashPaid") or 0)
        new_bank_paid = round2(data.get("bankPaid") or data.get("bank_paid") or 0)
        new_discount = round2(data.get("discount") or 0)
        if new_paid < 0 or new_bank_paid < 0 or new_discount < 0:
            raise HTTPException(status_code=400, detail="Paid amount, bank paid, and discount must be non-negative.")
        if new_bank_paid > new_paid:
            raise HTTPException(status_code=400, detail="Bank paid cannot exceed total paid amount.")
        new_cash_paid = max(Decimal('0'), new_paid - new_bank_paid)

        req_method = str(data.get("paymentMethod") or data.get("payment_method") or "").strip().lower()
        if req_method in ["cash", "bank", "split"]:
            new_payment_method = req_method
        elif new_bank_paid > 0 and new_cash_paid > 0:
            new_payment_method = "split"
        elif new_bank_paid > 0:
            new_payment_method = "bank"
        else:
            new_payment_method = "cash"

        bank_acct_id = data.get("bankAccountId") or data.get("bank_account_id")
        if new_bank_paid > 0 and not bank_acct_id:
            bank_acct_id = db_sale.bank_account_id
            if not bank_acct_id:
                raise HTTPException(status_code=400, detail="A bank account must be selected when bank_paid > 0.")

        # Revert old cash / bank payments
        old_bank_paid = round2(db_sale.bank_paid or 0)
        old_cash_paid = max(Decimal('0'), old_paid - old_bank_paid)
        if old_cash_paid > 0:
            cash = db.query(models.CashBalance).with_for_update().first()
            if cash:
                cash.balance = round2(cash.balance) - old_cash_paid
        if old_bank_paid > 0 and db_sale.bank_account_id:
            bank = db.query(models.BankAccount).filter(models.BankAccount.id == db_sale.bank_account_id).with_for_update().first()
            if bank:
                bank.balance = round2(bank.balance) - old_bank_paid

        # Delete old financial transactions for this sale
        db.query(models.FinancialTransaction).filter(
            models.FinancialTransaction.reference_id == sale_id,
            models.FinancialTransaction.reference_type == "sale"
        ).delete()

        # Apply new cash / bank payments
        if new_cash_paid > 0:
            cash = db.query(models.CashBalance).with_for_update().first()
            if cash:
                cash.balance = round2(cash.balance) + new_cash_paid
            else:
                cash = models.CashBalance(balance=new_cash_paid)
                db.add(cash)
                db.flush()
            cash_desc = f"Sale #{sale_id} (Split - Cash)" if new_payment_method == "split" else f"Sale #{sale_id}"
            db.add(models.FinancialTransaction(
                account_type="cash",
                transaction_type="sale",
                amount=new_cash_paid,
                description=cash_desc,
                reference_id=sale_id,
                reference_type="sale",
                customer_id=db_sale.customer_id,
                vendor_id=db_sale.vendor_id
            ))

        if new_bank_paid > 0:
            if bank_acct_id:
                bank = db.query(models.BankAccount).filter(models.BankAccount.id == bank_acct_id).with_for_update().first()
                if bank:
                    bank.balance = round2(bank.balance) + new_bank_paid
            bank_desc = f"Sale #{sale_id} (Split - Bank Transfer)" if new_payment_method == "split" else f"Sale #{sale_id}"
            db.add(models.FinancialTransaction(
                account_type="bank",
                bank_account_id=bank_acct_id,
                transaction_type="sale",
                amount=new_bank_paid,
                description=bank_desc,
                reference_id=sale_id,
                reference_type="sale",
                customer_id=db_sale.customer_id,
                vendor_id=db_sale.vendor_id
            ))

        db_sale.total_amount = new_total
        db_sale.discount = new_discount
        db_sale.paid_amount = new_paid
        db_sale.bank_paid = new_bank_paid
        db_sale.payment_method = new_payment_method
        db_sale.bank_account_id = bank_acct_id if new_bank_paid > 0 else None
        if "customerId" in data or "customer_id" in data:
            db_sale.customer_id = data.get("customerId") or data.get("customer_id")
        if "vendorId" in data or "vendor_id" in data:
            db_sale.vendor_id = data.get("vendorId") or data.get("vendor_id")

        # Apply new remaining balance to customer or vendor
        new_remaining = (new_total - new_discount) - new_paid
        if db_sale.customer_id:
            cust = db.query(models.Customer).filter(models.Customer.id == db_sale.customer_id).with_for_update().first()
            if cust:
                cust.pending_balance = round2(cust.pending_balance) + new_remaining
        if db_sale.vendor_id:
            vend = db.query(models.Vendor).filter(models.Vendor.id == db_sale.vendor_id).with_for_update().first()
            if vend:
                vend.pending_balance = round2(vend.pending_balance) - new_remaining

        db.commit()
        db.refresh(db_sale)
        return {**serialize_sale(db_sale), "success": True}
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        db.rollback()
        logger.error(f"Failed to update sale {sale_id} due to unexpected error: {str(e)}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"Failed to update sale transaction: {str(e)}")


# Sequence reset removed intentionally (CON-01: never reset PostgreSQL serial sequences on delete)

@router.delete("/sales/{sale_id}", dependencies=[Depends(require_admin)])
def delete_sale(sale_id: int, request: Request = None, db: Session = Depends(get_db)):
    from backend.api.people import calculate_actual_customer_balance, calculate_actual_vendor_balance
    acting_user = get_current_user(request, db) if request else None
    try:
        db_sale = db.query(models.Sale).filter(models.Sale.id == sale_id).with_for_update().first()
        if not db_sale:
            raise HTTPException(status_code=404, detail="Sale not found")

        old_total = round2(db_sale.total_amount)
        old_paid = round2(db_sale.paid_amount)
        prev_sale_snapshot = serialize_sale(db_sale)

        affected_customer_ids = {db_sale.customer_id} if db_sale.customer_id else set()
        affected_vendor_ids = {db_sale.vendor_id} if db_sale.vendor_id else set()

        # 1. Clean up any linked Sale Returns first so no orphaned return records remain
        linked_returns = db.query(models.SaleReturn).filter(models.SaleReturn.sale_id == sale_id).with_for_update().all()
        for db_ret in linked_returns:
            if db_ret.customer_id:
                affected_customer_ids.add(db_ret.customer_id)
            if db_ret.vendor_id:
                affected_vendor_ids.add(db_ret.vendor_id)
            ret_amt = round2(db_ret.total_amount)
            ret_cash = round2(getattr(db_ret, "cash_paid", 0) or 0)
            ret_bank = round2(getattr(db_ret, "bank_paid", 0) or 0)
            ret_method = getattr(db_ret, "refund_method", "credit") or "credit"
            if ret_cash == 0 and ret_bank == 0:
                if ret_method == "cash":
                    ret_cash = ret_amt
                elif ret_method == "bank":
                    ret_bank = ret_amt
            for rit in sorted(db_ret.items, key=lambda x: x.item_id):
                if getattr(rit, "is_damaged", False):
                    continue
                db_item = db.query(models.Item).filter(models.Item.id == rit.item_id).with_for_update().first()
                if db_item:
                    record_inventory_movement(
                        db, db_item, -round2(rit.quantity),
                        movement_type="SALE_RETURN_CANCEL",
                        reference_type="sale_return",
                        reference_id=db_ret.id,
                        notes=f"Revert Sale Return #{db_ret.id} on Sale #{sale_id} delete",
                    )
            if ret_cash > 0:
                cash = db.query(models.CashBalance).with_for_update().first()
                if cash:
                    cash.balance = round2(cash.balance) + ret_cash
            if ret_bank > 0 and db_ret.bank_account_id:
                bank = db.query(models.BankAccount).filter(models.BankAccount.id == db_ret.bank_account_id).with_for_update().first()
                if bank:
                    bank.balance = round2(bank.balance) + ret_bank
            db.query(models.FinancialTransaction).filter(
                models.FinancialTransaction.reference_id == db_ret.id,
                models.FinancialTransaction.reference_type == "sale_return"
            ).delete()
            db.query(models.SaleReturnItem).filter(models.SaleReturnItem.return_id == db_ret.id).delete()
            db.delete(db_ret)

        # 2. Revert item stock (restore stock back to inventory, sorted to prevent deadlocks)
        for old_item in sorted(db_sale.items, key=lambda x: x.item_id):
            it = db.query(models.Item).filter(models.Item.id == old_item.item_id).with_for_update().first()
            if it:
                record_inventory_movement(
                    db, it, round2(old_item.quantity),
                    movement_type="SALE_CANCEL",
                    reference_type="sale",
                    reference_id=sale_id,
                    notes=f"Restore stock on Sale #{sale_id} delete",
                )

        # 3. Revert cash / bank payments
        old_bank_paid = round2(db_sale.bank_paid or 0)
        old_cash_paid = max(Decimal('0'), old_paid - old_bank_paid)

        if old_cash_paid > 0:
            cash = db.query(models.CashBalance).with_for_update().first()
            if cash:
                cash.balance = round2(cash.balance) - old_cash_paid
        if old_bank_paid > 0 and db_sale.bank_account_id:
            bank = db.query(models.BankAccount).filter(models.BankAccount.id == db_sale.bank_account_id).with_for_update().first()
            if bank:
                bank.balance = round2(bank.balance) - old_bank_paid

        # 4. Delete financial transactions, line items, and sale header
        db.query(models.FinancialTransaction).filter(
            models.FinancialTransaction.reference_id == sale_id,
            models.FinancialTransaction.reference_type == "sale"
        ).delete()
        db.query(models.SaleItem).filter(models.SaleItem.sale_id == sale_id).delete()
        db.delete(db_sale)
        db.flush()

        # 5. Recompute exact customer / vendor pending balances from remaining records + opening_balance
        for cid in affected_customer_ids:
            cust = db.query(models.Customer).filter(models.Customer.id == cid).with_for_update().first()
            if cust:
                cust.pending_balance = calculate_actual_customer_balance(cid, db)
        for vid in affected_vendor_ids:
            vend = db.query(models.Vendor).filter(models.Vendor.id == vid).with_for_update().first()
            if vend:
                vend.pending_balance = calculate_actual_vendor_balance(vid, db)

        # Record tamper-evident audit log (sequences are never reset on deletion — CON-01)
        record_audit_log(
            db=db,
            operation_type="CANCEL",
            record_type="sale",
            record_id=sale_id,
            acting_user=acting_user,
            previous_state=prev_sale_snapshot,
            financial_impact=float(old_total),
            outcome="SUCCESS",
            reason=f"Admin cancelled Sale #{sale_id}; related data cleared, stock reverted, serial freed",
            client_ip=request.client.host if request and request.client else None
        )

        db.commit()

        return {"success": True, "message": f"Sale #{sale_id} deleted, related data cleared, and serial freed"}
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        db.rollback()
        logger.error(f"Failed to delete sale {sale_id}: {str(e)}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"Failed to delete sale transaction: {str(e)}")

# --- Purchases ---

def serialize_purchase(p: models.Purchase) -> Dict[str, Any]:
    # Defensively consolidate items by item_id to avoid any duplicate line items
    consolidated_p: Dict[int, Dict[str, Any]] = {}
    for it in (p.items or []):
        iid = it.item_id
        if iid in consolidated_p:
            entry = consolidated_p[iid]
            entry["quantity"] += float(it.quantity or 0)
            entry["total"] += float(it.total or 0)
        else:
            item_obj = {
                "id": it.item.id if it.item else it.item_id,
                "name": it.item.name if it.item else "",
                "nameUrdu": (it.item.name_urdu or "") if it.item else "",
                "name_urdu": (it.item.name_urdu or "") if it.item else "",
                "primaryUnit": it.item.primary_unit if it.item else "unit",
                "primary_unit": it.item.primary_unit if it.item else "unit",
                "secondaryUnit": it.item.secondary_unit if it.item else "piece",
                "secondary_unit": it.item.secondary_unit if it.item else "piece",
                "unitsInPrimary": it.item.units_in_primary if it.item else 1,
                "units_in_primary": it.item.units_in_primary if it.item else 1,
                "costPrice": float(it.item.cost_price or 0) if it.item else 0.0,
                "cost_price": float(it.item.cost_price or 0) if it.item else 0.0,
            } if it.item else None

            consolidated_p[iid] = {
                "id": it.id,
                "itemId": it.item_id,
                "item_id": it.item_id,
                "quantity": float(it.quantity or 0),
                "cost": float(it.cost or 0),
                "rate": float(it.cost or 0),
                "total": float(it.total or 0),
                "reorderLevel": it.reorder_level,
                "reorder_level": it.reorder_level,
                "expiryDate": it.expiry_date.isoformat() if it.expiry_date else None,
                "expiry_date": it.expiry_date.isoformat() if it.expiry_date else None,
                "itemName": it.item.name if it.item else f"Item #{it.item_id}",
                "item_name": it.item.name if it.item else f"Item #{it.item_id}",
                "itemNameUrdu": (it.item.name_urdu or "") if it.item else "",
                "item_name_urdu": (it.item.name_urdu or "") if it.item else "",
                "nameUrdu": (it.item.name_urdu or "") if it.item else "",
                "name_urdu": (it.item.name_urdu or "") if it.item else "",
                "item": item_obj,
            }
    items_data = list(consolidated_p.values())

    vendor_data = {
        "id": p.vendor.id,
        "name": p.vendor.name,
        "contact": p.vendor.contact or "",
        "address": p.vendor.address or "",
        "distributorName": p.vendor.distributor_name or "",
        "distributor_name": p.vendor.distributor_name or "",
        "pendingBalance": float(p.vendor.pending_balance or 0),
        "pending_balance": float(p.vendor.pending_balance or 0),
    } if p.vendor else None

    customer_data = {
        "id": p.customer.id,
        "name": p.customer.name,
        "phone": p.customer.phone or "",
        "address": p.customer.address or "",
        "pendingBalance": float(p.customer.pending_balance or 0),
        "pending_balance": float(p.customer.pending_balance or 0),
    } if p.customer else None

    bank_data = {
        "id": p.bank_account.id,
        "name": p.bank_account.bank_name,
        "bankName": p.bank_account.bank_name,
        "bank_name": p.bank_account.bank_name,
        "accountNumber": p.bank_account.account_number,
        "account_number": p.bank_account.account_number,
    } if p.bank_account else None

    tot = float(p.total_amount or 0)
    discount_p = float(p.discount or 0)
    paid = float(p.paid_amount or 0)
    bank_paid = float(p.bank_paid or 0)
    cash_paid = max(0.0, paid - bank_paid)
    party_name = p.vendor.name if p.vendor else (p.customer.name if p.customer else "Walk-in Vendor")
    party_type = "vendor" if p.vendor_id else ("customer" if p.customer_id else "vendor")
    p_method = p.payment_method if (hasattr(p, 'payment_method') and p.payment_method) else ("split" if (bank_paid > 0 and cash_paid > 0) else ("bank" if bank_paid > 0 else "cash"))

    return {
        "id": p.id,
        "date": p.date.isoformat() if p.date else None,
        "vendorId": p.vendor_id,
        "vendor_id": p.vendor_id,
        "customerId": p.customer_id,
        "customer_id": p.customer_id,
        "vendorName": party_name,
        "vendor_name": party_name,
        "customerName": customer_data["name"] if customer_data else party_name,
        "customer_name": customer_data["name"] if customer_data else party_name,
        "partyName": party_name,
        "party_name": party_name,
        "partyType": party_type,
        "party_type": party_type,
        "vendor": vendor_data,
        "customer": customer_data,
        "totalAmount": tot,
        "total_amount": tot,
        "discount": discount_p,
        "netAmount": max(0.0, tot - discount_p),
        "net_amount": max(0.0, tot - discount_p),
        "paidAmount": paid,
        "paid_amount": paid,
        "bankPaid": bank_paid,
        "bank_paid": bank_paid,
        "cashPaid": cash_paid,
        "cash_paid": cash_paid,
        "bankAccountId": p.bank_account_id,
        "bank_account_id": p.bank_account_id,
        "bankAccount": bank_data,
        "bank_account": bank_data,
        "paymentMethod": p_method,
        "payment_method": p_method,
        "notes": p.notes or "",
        "items": items_data,
        "_entryType": "purchase"
    }

@router.get("/purchases")
def get_purchases(
    start_date: Optional[str] = Query(None, alias="startDate"),
    end_date: Optional[str] = Query(None, alias="endDate"),
    startDate: Optional[str] = Query(None),
    endDate: Optional[str] = Query(None),
    include_returns: bool = Query(True),
    db: Session = Depends(get_db)
):
    start_str = start_date or startDate
    end_str = end_date or endDate

    now_local = datetime.now()
    if start_str:
        try:
            start_val = datetime.strptime(str(start_str)[:10], "%Y-%m-%d").replace(hour=0, minute=0, second=0, microsecond=0)
        except Exception:
            start_val = (now_local - timedelta(days=30)).replace(hour=0, minute=0, second=0, microsecond=0)
    else:
        start_val = (now_local - timedelta(days=30)).replace(hour=0, minute=0, second=0, microsecond=0)

    if end_str:
        try:
            end_val = datetime.strptime(str(end_str)[:10], "%Y-%m-%d").replace(hour=23, minute=59, second=59, microsecond=999999)
        except Exception:
            end_val = now_local.replace(hour=23, minute=59, second=59, microsecond=999999)
    else:
        end_val = now_local.replace(hour=23, minute=59, second=59, microsecond=999999)

    from sqlalchemy.orm import selectinload, joinedload
    purchases = (
        db.query(models.Purchase)
        .options(
            selectinload(models.Purchase.items).joinedload(models.PurchaseItem.item),
            joinedload(models.Purchase.vendor),
            joinedload(models.Purchase.customer),
            joinedload(models.Purchase.bank_account),
        )
        .filter(
            models.Purchase.date >= start_val,
            models.Purchase.date <= end_val,
        )
        .order_by(models.Purchase.date.desc(), models.Purchase.id.desc())
        .all()
    )

    results = [serialize_purchase(p) for p in purchases]

    if include_returns:
        returns = (
            db.query(models.PurchaseReturn)
            .options(
                selectinload(models.PurchaseReturn.items).joinedload(models.PurchaseReturnItem.item),
                joinedload(models.PurchaseReturn.vendor),
            )
            .filter(
                models.PurchaseReturn.date >= start_val,
                models.PurchaseReturn.date <= end_val,
            )
            .order_by(models.PurchaseReturn.date.desc(), models.PurchaseReturn.id.desc())
            .all()
        )

        for r in returns:
            r_items = []
            for it in r.items:
                r_items.append({
                    "id": it.id,
                    "itemId": it.item_id,
                    "item_id": it.item_id,
                    "quantity": float(it.quantity or 0),
                    "cost": float(it.cost or 0),
                    "rate": float(it.cost or 0),
                    "total": float(it.total or 0),
                    "itemName": it.item.name if it.item else "",
                    "item_name": it.item.name if it.item else "",
                    "item": {
                        "id": it.item.id if it.item else it.item_id,
                        "name": it.item.name if it.item else "",
                        "nameUrdu": (it.item.name_urdu or "") if it.item else "",
                        "name_urdu": (it.item.name_urdu or "") if it.item else "",
                        "primaryUnit": it.item.primary_unit if it.item else "unit",
                        "secondaryUnit": it.item.secondary_unit if it.item else "piece",
                        "unitsInPrimary": it.item.units_in_primary if it.item else 1,
                    } if it.item else None
                })

            vend_data = {
                "id": r.vendor.id,
                "name": r.vendor.name,
                "contact": r.vendor.contact or "",
                "address": r.vendor.address or "",
                "pendingBalance": float(r.vendor.pending_balance or 0),
                "pending_balance": float(r.vendor.pending_balance or 0),
            } if r.vendor else None

            amt = float(r.total_amount or 0)
            v_name = r.vendor.name if r.vendor else (r.customer.name if r.customer else "Walk-in Vendor")
            results.append({
                "id": r.id,
                "purchaseId": r.purchase_id,
                "purchase_id": r.purchase_id,
                "date": r.date.isoformat() if r.date else None,
                "vendorId": r.vendor_id,
                "vendor_id": r.vendor_id,
                "customerId": r.customer_id,
                "customer_id": r.customer_id,
                "vendorName": v_name,
                "vendor_name": v_name,
                "partyName": v_name,
                "party_name": v_name,
                "partyType": "vendor" if r.vendor_id else "customer",
                "vendor": vend_data,
                "customer": None,
                "totalAmount": amt,
                "total_amount": amt,
                "paidAmount": amt,
                "paid_amount": amt,
                "bankPaid": 0.0,
                "bank_paid": 0.0,
                "bankAccountId": None,
                "bank_account_id": None,
                "bankAccount": None,
                "bank_account": None,
                "items": r_items,
                "notes": r.notes or "",
                "_entryType": "purchase_return"
            })

    results.sort(key=lambda x: (x.get("date") or "", x.get("id") or 0), reverse=True)
    return results

def _serialize_purchase_summary(p: models.Purchase) -> Dict[str, Any]:
    """Slim camelCase summary for Purchase History table (line items fetched on demand when expanded/printed)."""
    total_amt = float(p.total_amount or 0)
    discount_amt = float(p.discount or 0)
    paid_amt = float(p.paid_amount or 0)
    bank_paid_amt = float(p.bank_paid or 0)
    cash_paid_amt = max(0.0, paid_amt - bank_paid_amt)
    v_name = p.vendor.name if p.vendor else (p.customer.name if p.customer else "Walk-in Vendor")
    return {
        "id": p.id,
        "billNumber": p.id,
        "date": p.date.isoformat() if p.date else None,
        "vendorId": p.vendor_id,
        "customerId": p.customer_id,
        "vendorName": v_name,
        "vendor": {"id": p.vendor.id, "name": p.vendor.name, "contact": p.vendor.contact or ""} if p.vendor else None,
        "customer": {"id": p.customer.id, "name": p.customer.name, "phone": p.customer.phone or ""} if p.customer else None,
        "totalAmount": total_amt,
        "discount": discount_amt,
        "netAmount": max(0.0, total_amt - discount_amt),
        "paidAmount": paid_amt,
        "bankPaid": bank_paid_amt,
        "cashPaid": cash_paid_amt,
        "paymentMethod": p.payment_method or ("split" if (bank_paid_amt > 0 and cash_paid_amt > 0) else ("bank" if bank_paid_amt > 0 else "cash")),
        "bankAccountId": p.bank_account_id,
        "bankAccount": {"id": p.bank_account.id, "bankName": p.bank_account.bank_name} if p.bank_account else None,
        "notes": p.notes or "",
        "items": [],
        "_entryType": "purchase",
    }


def _serialize_purchase_return_summary(r: models.PurchaseReturn) -> Dict[str, Any]:
    amt = float(r.total_amount or 0)
    c_paid = float(getattr(r, "cash_paid", 0) or 0)
    b_paid = float(getattr(r, "bank_paid", 0) or 0)
    ref_method = getattr(r, "refund_method", "credit") or "credit"
    if c_paid == 0 and b_paid == 0:
        if ref_method == "cash":
            c_paid = amt
        elif ref_method == "bank":
            b_paid = amt
    paid_amt = c_paid + b_paid
    v_name = r.vendor.name if r.vendor else (r.customer.name if getattr(r, "customer", None) else "Walk-in Vendor")
    return {
        "id": r.id,
        "purchaseId": r.purchase_id,
        "billNumber": f"PR-{r.id}",
        "date": r.date.isoformat() if r.date else None,
        "vendorId": r.vendor_id,
        "customerId": getattr(r, "customer_id", None),
        "vendorName": v_name,
        "vendor": {"id": r.vendor.id, "name": r.vendor.name, "contact": r.vendor.contact or ""} if r.vendor else None,
        "totalAmount": amt,
        "discount": 0.0,
        "netAmount": amt,
        "paidAmount": paid_amt,
        "bankPaid": b_paid,
        "cashPaid": c_paid,
        "paymentMethod": ref_method,
        "refundMethod": ref_method,
        "notes": r.notes or "",
        "items": [],
        "_entryType": "purchase_return",
    }


@router.get("/purchases/paginated")
def get_purchases_paginated(
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    start_date: Optional[str] = Query(None, alias="startDate"),
    end_date: Optional[str] = Query(None, alias="endDate"),
    startDate: Optional[str] = Query(None),
    endDate: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    sort_by: str = Query("date"),
    sort_dir: str = Query("desc"),
    include_returns: bool = Query(True),
    db: Session = Depends(get_db),
):
    start_str = start_date or startDate
    end_str = end_date or endDate
    start_val, end_val = _parse_date_range(start_str, end_str)
    s_term = (search or "").strip() if isinstance(search, str) else ""

    purch_q = db.query(models.Purchase).filter(
        models.Purchase.date >= start_val,
        models.Purchase.date <= end_val,
    )
    if s_term:
        like_pat = f"%{s_term}%"
        purch_q = (
            purch_q
            .outerjoin(models.Vendor, models.Purchase.vendor_id == models.Vendor.id)
            .outerjoin(models.Customer, models.Purchase.customer_id == models.Customer.id)
        )
        conds = [models.Vendor.name.ilike(like_pat), models.Customer.name.ilike(like_pat)]
        if s_term.lower() in "walk-in":
            conds.append(and_(models.Purchase.vendor_id.is_(None), models.Purchase.customer_id.is_(None)))
        purch_q = purch_q.filter(or_(*conds))

    p_agg = purch_q.with_entities(
        func.count(models.Purchase.id),
        func.coalesce(func.sum(models.Purchase.total_amount), 0),
        func.coalesce(func.sum(models.Purchase.discount), 0),
        func.coalesce(func.sum(models.Purchase.paid_amount), 0),
    ).one()
    total_purch_cnt = int(p_agg[0] or 0)
    purch_bill = float(p_agg[1] or 0)
    purch_disc = float(p_agg[2] or 0)
    purch_paid = float(p_agg[3] or 0)

    total_ret_cnt = 0
    ret_bill = 0.0
    ret_paid = 0.0
    ret_q = None
    if include_returns:
        ret_q = db.query(models.PurchaseReturn).filter(
            models.PurchaseReturn.date >= start_val,
            models.PurchaseReturn.date <= end_val,
        )
        if s_term:
            like_pat = f"%{s_term}%"
            ret_q = (
                ret_q
                .outerjoin(models.Vendor, models.PurchaseReturn.vendor_id == models.Vendor.id)
                .outerjoin(models.Customer, models.PurchaseReturn.customer_id == models.Customer.id)
            )
            conds = [models.Vendor.name.ilike(like_pat), models.Customer.name.ilike(like_pat)]
            if s_term.lower() in "walk-in":
                conds.append(and_(models.PurchaseReturn.vendor_id.is_(None), models.PurchaseReturn.customer_id.is_(None)))
            ret_q = ret_q.filter(or_(*conds))

        r_agg = ret_q.with_entities(
            func.count(models.PurchaseReturn.id),
            func.coalesce(func.sum(models.PurchaseReturn.total_amount), 0),
            func.coalesce(func.sum(func.coalesce(models.PurchaseReturn.cash_paid, 0) + func.coalesce(models.PurchaseReturn.bank_paid, 0)), 0),
        ).one()
        total_ret_cnt = int(r_agg[0] or 0)
        ret_bill = float(r_agg[1] or 0)
        ret_paid = float(r_agg[2] or 0)

    total_all = total_purch_cnt + total_ret_cnt
    total_pages = max(1, (total_all + page_size - 1) // page_size)
    safe_page = min(page, total_pages)
    offset = (safe_page - 1) * page_size
    fetch_cap = offset + page_size

    is_asc = sort_dir.lower() == "asc"
    p_col = models.Purchase.total_amount if sort_by == "total_amount" else (models.Purchase.paid_amount if sort_by == "paid_amount" else models.Purchase.date)
    p_order = asc(p_col) if is_asc else desc(p_col)
    p_id_order = asc(models.Purchase.id) if is_asc else desc(models.Purchase.id)

    purch_rows = (
        purch_q
        .options(joinedload(models.Purchase.vendor), joinedload(models.Purchase.customer), joinedload(models.Purchase.bank_account))
        .order_by(p_order, p_id_order)
        .limit(fetch_cap)
        .all()
    )
    combined = [_serialize_purchase_summary(p) for p in purch_rows]

    if include_returns and ret_q is not None and total_ret_cnt > 0:
        r_col = models.PurchaseReturn.total_amount if sort_by == "total_amount" else models.PurchaseReturn.date
        r_order = asc(r_col) if is_asc else desc(r_col)
        r_id_order = asc(models.PurchaseReturn.id) if is_asc else desc(models.PurchaseReturn.id)
        ret_rows = (
            ret_q
            .options(joinedload(models.PurchaseReturn.vendor), joinedload(models.PurchaseReturn.customer))
            .order_by(r_order, r_id_order)
            .limit(fetch_cap)
            .all()
        )
        combined.extend([_serialize_purchase_return_summary(r) for r in ret_rows])

    sort_key_fn = (
        (lambda x: (x["totalAmount"], x["id"])) if sort_by == "total_amount"
        else ((lambda x: (x["paidAmount"], x["id"])) if sort_by == "paid_amount"
              else (lambda x: (x["date"] or "", x["id"])))
    )
    combined.sort(key=sort_key_fn, reverse=not is_asc)
    page_items = combined[offset:offset + page_size]

    total_bill = purch_bill - ret_bill
    total_discounts = purch_disc
    total_paid = purch_paid - ret_paid
    total_pending = total_bill - total_paid

    return {
        "items": page_items,
        "pagination": {
            "page": safe_page,
            "pageSize": page_size,
            "total": total_all,
            "totalPages": total_pages,
        },
        "summary": {
            "totalRecords": total_all,
            "totalBill": total_bill,
            "totalDiscounts": total_discounts,
            "totalPaid": total_paid,
            "totalPending": total_pending,
        },
    }


@router.get("/purchases/{purchase_id}")
def get_purchase(purchase_id: int, db: Session = Depends(get_db)):
    purchase = db.query(models.Purchase).filter(models.Purchase.id == purchase_id).first()
    if not purchase:
        raise HTTPException(status_code=404, detail="Purchase not found")
    return serialize_purchase(purchase)

@router.post("/purchases")
def create_purchase(
    purchase: schemas.PurchaseCreate,
    request: Request = None,
    current_user: models.AuthUser = Depends(require_current_user),
    db: Session = Depends(get_db),
):
    from backend.services.financial_service import (
        d2, validate_positive, validate_non_negative, lock_cash_balance,
        lock_bank_account, record_inventory_movement, check_idempotency, save_idempotency,
    )
    try:
        uid = current_user.id if current_user else None
        idem_key, req_hash, cached = check_idempotency(db, request, uid, "POST:/api/purchases", purchase.model_dump())
        if cached is not None:
            return cached

        if not purchase.items:
            raise HTTPException(status_code=400, detail="Purchase must contain at least one item.")

        # Always compute total_amount server-side from line items (FIN-01)
        total_amount = Decimal("0.00")
        for pi in purchase.items:
            q = validate_positive(pi.quantity, "Purchase quantity")
            c = validate_non_negative(pi.cost, "Purchase cost")
            total_amount += d2(q * c)

        paid_amount = validate_non_negative(purchase.paid_amount or 0, "Paid amount")
        bank_paid = validate_non_negative(purchase.bank_paid or 0, "Bank paid")
        if bank_paid > paid_amount:
            raise HTTPException(status_code=400, detail="bank_paid cannot exceed paid_amount.")
        cash_paid = paid_amount - bank_paid

        req_method = str(purchase.payment_method or "").strip().lower()
        if req_method in ["cash", "bank", "split"]:
            payment_method = req_method
        elif bank_paid > 0 and cash_paid > 0:
            payment_method = "split"
        elif bank_paid > 0:
            payment_method = "bank"
        else:
            payment_method = "cash"

        bank = lock_bank_account(db, purchase.bank_account_id, required=(bank_paid > 0))

        vendor = None
        if purchase.vendor_id:
            vendor = db.query(models.Vendor).filter(models.Vendor.id == purchase.vendor_id).with_for_update().first()
            if not vendor:
                raise HTTPException(status_code=400, detail="Vendor not found")

        customer = None
        if purchase.customer_id:
            customer = db.query(models.Customer).filter(models.Customer.id == purchase.customer_id).with_for_update().first()
            if not customer:
                raise HTTPException(status_code=400, detail="Customer not found")

        current_now = datetime.now().astimezone()
        purchase_datetime = current_now
        if purchase.date:
            if isinstance(purchase.date, datetime):
                if purchase.date.hour == 0 and purchase.date.minute == 0 and purchase.date.second == 0:
                    purchase_datetime = datetime.combine(purchase.date.date(), current_now.timetz())
                elif purchase.date.tzinfo is None:
                    purchase_datetime = purchase.date.replace(tzinfo=current_now.tzinfo)
                else:
                    purchase_datetime = purchase.date
            elif isinstance(purchase.date, date):
                if purchase.date == current_now.date():
                    purchase_datetime = current_now
                else:
                    purchase_datetime = datetime.combine(purchase.date, current_now.timetz())

        discount_purch = round2(purchase.discount or 0)
        net_purch_total = max(Decimal('0'), total_amount - discount_purch)
        db_purchase = models.Purchase(
            vendor_id=purchase.vendor_id,
            customer_id=purchase.customer_id,
            total_amount=total_amount,
            discount=discount_purch,
            paid_amount=paid_amount,
            bank_paid=bank_paid,
            payment_method=payment_method,
            bank_account_id=purchase.bank_account_id if bank_paid > 0 else None,
            date=purchase_datetime,
            notes=purchase.notes
        )
        db.add(db_purchase)
        db.flush()

        # Sort purchase line items deterministically by item_id (PERF-02)
        sorted_pitems = sorted(purchase.items, key=lambda x: x.item_id)
        affected_items_by_id = {}
        for pi in sorted_pitems:
            db_item = db.query(models.Item).filter(models.Item.id == pi.item_id, models.Item.is_active == True).with_for_update().first()
            if not db_item:
                raise HTTPException(status_code=400, detail=f"Item {pi.item_id} not found or inactive")
                
            qty = round2(pi.quantity)
            cost = round2(pi.cost)
            total = qty * cost
            
            raw_exp = pi.expiry_date
            exp_date = None
            if raw_exp:
                try:
                    exp_date = raw_exp if isinstance(raw_exp, date) else datetime.strptime(str(raw_exp)[:10], "%Y-%m-%d").date()
                except Exception:
                    exp_date = None

            db_purchase_item = models.PurchaseItem(
                purchase_id=db_purchase.id,
                item_id=pi.item_id,
                quantity=qty,
                cost=cost,
                total=total,
                reorder_level=pi.reorder_level,
                expiry_date=exp_date
            )
            db.add(db_purchase_item)
            
            record_inventory_movement(
                db=db,
                item=db_item,
                quantity_delta=qty,
                movement_type="PURCHASE",
                reference_type="purchase",
                reference_id=db_purchase.id,
                user_id=uid,
            )

            units_in_primary = max(1, db_item.units_in_primary or 1)
            db_item.cost_price = cost
            db_item.primary_purchase_rate = d2(cost * units_in_primary)
            raw_reorder = pi.reorder_level
            if raw_reorder is not None and str(raw_reorder).strip() != "":
                try:
                    db_item.reorder_level = int(raw_reorder)
                except (ValueError, TypeError):
                    pass
            affected_items_by_id[db_item.id] = (db_item, exp_date)

        db.flush()
        for iid in sorted(affected_items_by_id.keys()):
            db_item, exp_date = affected_items_by_id[iid]
            if purchase.date is None:
                # Live purchase entry is always authoritative (avoids UTC vs local timezone skew)
                db_item.expiry_date = exp_date
            else:
                sync_item_expiry_from_latest_purchase(db, db_item)

        remaining = net_purch_total - paid_amount
        if vendor:
            vendor.pending_balance += remaining
            vendor.last_visit = purchase_datetime
        if customer:
            customer.pending_balance -= remaining
            customer.last_visit = purchase_datetime

        if cash_paid > 0:
            cash = lock_cash_balance(db)
            cash.balance = d2(cash.balance) - cash_paid

            cash_desc = f"Purchase #{db_purchase.id} (Split - Cash)" if payment_method == "split" else f"Purchase #{db_purchase.id}"
            ft = models.FinancialTransaction(
                account_type="cash",
                transaction_type="purchase",
                entry_side="credit",
                amount=cash_paid,
                description=cash_desc,
                reference_id=db_purchase.id,
                reference_type="purchase",
                customer_id=purchase.customer_id,
                vendor_id=purchase.vendor_id
            )
            db.add(ft)

        if bank_paid > 0:
            bank.balance = d2(bank.balance) - bank_paid

            bank_desc = f"Purchase #{db_purchase.id} (Split - Bank Transfer)" if payment_method == "split" else f"Purchase #{db_purchase.id}"
            ft = models.FinancialTransaction(
                account_type="bank",
                bank_account_id=bank.id,
                transaction_type="purchase",
                entry_side="credit",
                amount=bank_paid,
                description=bank_desc,
                reference_id=db_purchase.id,
                reference_type="purchase",
                customer_id=purchase.customer_id,
                vendor_id=purchase.vendor_id
            )
            db.add(ft)

        db.flush()
        result = serialize_purchase(db_purchase)
        save_idempotency(db, idem_key, req_hash, uid, "POST:/api/purchases", 200, result)
        db.commit()
        db.refresh(db_purchase)
        return result
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        db.rollback()
        logger.error(f"Failed to create purchase due to unexpected error: {str(e)}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"Failed to process purchase transaction: {str(e)}")

def sync_item_expiry_from_latest_purchase(db: Session, item: models.Item) -> None:
    """Recalculate an item's expiry_date from its latest valid purchase entry."""
    latest_pi = (
        db.query(models.PurchaseItem)
        .join(models.Purchase, models.PurchaseItem.purchase_id == models.Purchase.id)
        .filter(models.PurchaseItem.item_id == item.id)
        .order_by(models.Purchase.date.desc(), models.Purchase.id.desc(), models.PurchaseItem.id.desc())
        .first()
    )
    item.expiry_date = latest_pi.expiry_date if latest_pi is not None else None


@router.patch("/purchases/{purchase_id}", dependencies=[Depends(require_admin)])
@router.put("/purchases/{purchase_id}", dependencies=[Depends(require_admin)])
def update_purchase(purchase_id: int, data: Dict[str, Any], db: Session = Depends(get_db)):
    try:
        db_purchase = db.query(models.Purchase).filter(models.Purchase.id == purchase_id).with_for_update().first()
        if not db_purchase:
            raise HTTPException(status_code=404, detail="Purchase not found")

        old_total = round2(db_purchase.total_amount)
        old_discount = round2(db_purchase.discount or 0)
        old_paid = round2(db_purchase.paid_amount)
        old_bank_paid = round2(db_purchase.bank_paid or 0)
        old_cash_paid = old_paid - old_bank_paid
        old_remaining = (old_total - old_discount) - old_paid

        # Revert old vendor / customer balance
        if db_purchase.vendor_id:
            vend = db.query(models.Vendor).filter(models.Vendor.id == db_purchase.vendor_id).with_for_update().first()
            if vend:
                vend.pending_balance = round2(vend.pending_balance) - old_remaining
        if db_purchase.customer_id:
            cust = db.query(models.Customer).filter(models.Customer.id == db_purchase.customer_id).with_for_update().first()
            if cust:
                cust.pending_balance = round2(cust.pending_balance) + old_remaining

        # Revert old items stock (sorted to prevent deadlocks)
        sorted_old_pitems = sorted(db_purchase.items, key=lambda x: x.item_id)
        affected_item_ids = {old_item.item_id for old_item in sorted_old_pitems}
        for old_item in sorted_old_pitems:
            it = db.query(models.Item).filter(models.Item.id == old_item.item_id).with_for_update().first()
            if it:
                record_inventory_movement(
                    db, it, -round2(old_item.quantity),
                    movement_type="PURCHASE_UPDATE_REVERT",
                    reference_type="purchase",
                    reference_id=purchase_id,
                    notes=f"Revert stock on Purchase #{purchase_id} update",
                )

        # Revert old cash / bank payment
        if old_cash_paid > 0:
            cash = db.query(models.CashBalance).with_for_update().first()
            if cash:
                cash.balance = round2(cash.balance) + old_cash_paid
        if old_bank_paid > 0 and db_purchase.bank_account_id:
            bank = db.query(models.BankAccount).filter(models.BankAccount.id == db_purchase.bank_account_id).with_for_update().first()
            if bank:
                bank.balance = round2(bank.balance) + old_bank_paid

        # Delete old financial transactions
        db.query(models.FinancialTransaction).filter(
            models.FinancialTransaction.reference_id == purchase_id,
            models.FinancialTransaction.reference_type == "purchase"
        ).delete()

        # Delete old items explicitly to prevent NULL purchase_id update
        for old_item in list(db_purchase.items):
            db.delete(old_item)
        db_purchase.items = []
        db.flush()

        # Consolidate items by item_id to guarantee no duplicate rows
        consolidated_pitems = {}
        for pi in (data.get("items") or []):
            raw_id = pi.get("itemId") or pi.get("item_id")
            if not raw_id:
                continue
            iid = int(raw_id)
            qty = round2(pi.get("quantity") or 0)
            cost = round2(pi.get("cost") or pi.get("rate") or 0)
            raw_reorder = pi.get("reorderLevel") if pi.get("reorderLevel") is not None else pi.get("reorder_level")
            raw_expiry = pi.get("expiryDate") if pi.get("expiryDate") is not None else pi.get("expiry_date")
            if iid in consolidated_pitems:
                consolidated_pitems[iid]["quantity"] += qty
                consolidated_pitems[iid]["cost"] = cost
                if raw_reorder is not None and str(raw_reorder).strip() != "":
                    consolidated_pitems[iid]["reorderLevel"] = raw_reorder
                if raw_expiry:
                    consolidated_pitems[iid]["expiryDate"] = raw_expiry
            else:
                consolidated_pitems[iid] = {
                    "quantity": qty,
                    "cost": cost,
                    "reorderLevel": raw_reorder,
                    "expiryDate": raw_expiry
                }

        sorted_pitem_ids = sorted(consolidated_pitems.keys())
        new_total = Decimal('0')
        for item_id in sorted_pitem_ids:
            pi_info = consolidated_pitems[item_id]
            qty = pi_info["quantity"]
            cost = pi_info["cost"]
            line_total = qty * cost
            new_total += line_total

            db_item = db.query(models.Item).filter(models.Item.id == item_id).with_for_update().first()
            if not db_item:
                raise HTTPException(status_code=400, detail=f"Item {item_id} not found")

            record_inventory_movement(
                db, db_item, qty,
                movement_type="PURCHASE_UPDATE",
                reference_type="purchase",
                reference_id=purchase_id,
                notes=f"Updated Purchase #{purchase_id}",
            )
            units_in_primary = max(1, db_item.units_in_primary or 1)
            db_item.cost_price = cost
            db_item.primary_purchase_rate = cost * units_in_primary

            raw_reorder_val = pi_info.get("reorderLevel")
            if raw_reorder_val is not None and str(raw_reorder_val).strip() != "":
                try:
                    db_item.reorder_level = int(raw_reorder_val)
                except (ValueError, TypeError):
                    pass

            raw_exp = pi_info.get("expiryDate")
            exp_date = None
            if raw_exp:
                try:
                    exp_date = datetime.strptime(str(raw_exp)[:10], "%Y-%m-%d").date()
                except Exception:
                    exp_date = None
            affected_item_ids.add(item_id)

            db_pi = models.PurchaseItem(
                purchase=db_purchase,
                item_id=item_id,
                quantity=qty,
                cost=cost,
                total=line_total,
                reorder_level=db_item.reorder_level if raw_reorder_val is not None else pi_info.get("reorderLevel"),
                expiry_date=exp_date
            )
            db.add(db_pi)

        new_paid = round2(data.get("paidAmount") or data.get("paid_amount") or 0)
        new_bank_paid = round2(data.get("bankPaid") or data.get("bank_paid") or 0)
        if new_paid < 0 or new_bank_paid < 0:
            raise HTTPException(status_code=400, detail="Paid amount and bank paid must be non-negative.")
        if new_bank_paid > new_paid:
            raise HTTPException(status_code=400, detail="Bank paid cannot exceed total paid amount.")
        new_cash_paid = max(Decimal('0'), new_paid - new_bank_paid)
        bank_acct_id = data.get("bankAccountId") or data.get("bank_account_id")

        req_method = str(data.get("paymentMethod") or data.get("payment_method") or "").strip().lower()
        if req_method in ["cash", "bank", "split"]:
            new_payment_method = req_method
        elif new_bank_paid > 0 and new_cash_paid > 0:
            new_payment_method = "split"
        elif new_bank_paid > 0:
            new_payment_method = "bank"
        else:
            new_payment_method = "cash"

        new_discount = round2(data.get("discount") or 0)
        db_purchase.total_amount = new_total
        db_purchase.discount = new_discount
        db_purchase.paid_amount = new_paid
        db_purchase.bank_paid = new_bank_paid
        db_purchase.payment_method = new_payment_method
        db_purchase.bank_account_id = bank_acct_id if new_bank_paid > 0 else None

        if "vendorId" in data or "vendor_id" in data:
            db_purchase.vendor_id = data.get("vendorId") or data.get("vendor_id")
        if "customerId" in data or "customer_id" in data:
            db_purchase.customer_id = data.get("customerId") or data.get("customer_id")
        if "notes" in data:
            db_purchase.notes = data.get("notes") or None
        if "date" in data and data.get("date"):
            try:
                date_val = data.get("date")
                if isinstance(date_val, str):
                    clean_date_str = date_val.replace("Z", "+00:00")
                    parsed_dt = datetime.fromisoformat(clean_date_str)
                    local_now = datetime.now().astimezone()
                    if len(clean_date_str) <= 10 or (parsed_dt.hour == 0 and parsed_dt.minute == 0 and parsed_dt.second == 0):
                        base_time = db_purchase.date.timetz() if db_purchase.date and db_purchase.date.tzinfo else local_now.timetz()
                        db_purchase.date = datetime.combine(parsed_dt.date(), base_time)
                    elif parsed_dt.tzinfo is None:
                        db_purchase.date = parsed_dt.replace(tzinfo=local_now.tzinfo)
                    else:
                        db_purchase.date = parsed_dt
                elif hasattr(date_val, "isoformat"):
                    db_purchase.date = date_val
            except Exception as e:
                logger.warning(f"Could not parse updated purchase date: {e}")

        # Apply new vendor / customer balance
        new_remaining = (new_total - new_discount) - new_paid
        if db_purchase.vendor_id:
            vend = db.query(models.Vendor).filter(models.Vendor.id == db_purchase.vendor_id).with_for_update().first()
            if vend:
                vend.pending_balance = round2(vend.pending_balance) + new_remaining
        if db_purchase.customer_id:
            cust = db.query(models.Customer).filter(models.Customer.id == db_purchase.customer_id).with_for_update().first()
            if cust:
                cust.pending_balance = round2(cust.pending_balance) - new_remaining

        # Apply new cash / bank deductions
        if new_cash_paid > 0:
            cash = db.query(models.CashBalance).with_for_update().first()
            if cash:
                cash.balance = round2(cash.balance) - new_cash_paid
            else:
                cash = models.CashBalance(balance=-new_cash_paid)
                db.add(cash)
                db.flush()
            cash_desc = f"Purchase #{purchase_id} (Split - Cash)" if new_payment_method == "split" else f"Purchase #{purchase_id}"
            ft = models.FinancialTransaction(
                account_type="cash",
                transaction_type="purchase",
                amount=new_cash_paid,
                description=cash_desc,
                reference_id=purchase_id,
                reference_type="purchase",
                customer_id=db_purchase.customer_id,
                vendor_id=db_purchase.vendor_id
            )
            db.add(ft)

        if new_bank_paid > 0:
            if not db_purchase.bank_account_id:
                raise HTTPException(status_code=400, detail="A bank account must be selected when bank_paid > 0.")
            bank = db.query(models.BankAccount).filter(models.BankAccount.id == db_purchase.bank_account_id).with_for_update().first()
            if not bank:
                raise HTTPException(status_code=400, detail=f"Bank account #{db_purchase.bank_account_id} not found.")
            bank.balance = round2(bank.balance) - new_bank_paid
            bank_desc = f"Purchase #{purchase_id} (Split - Bank Transfer)" if new_payment_method == "split" else f"Purchase #{purchase_id}"
            ft = models.FinancialTransaction(
                account_type="bank",
                bank_account_id=db_purchase.bank_account_id,
                transaction_type="purchase",
                amount=new_bank_paid,
                description=bank_desc,
                reference_id=purchase_id,
                reference_type="purchase",
                customer_id=db_purchase.customer_id,
                vendor_id=db_purchase.vendor_id
            )
            db.add(ft)

        # Recalculate expiry_date for all affected items based on their latest valid purchase
        db.flush()
        for iid in sorted(affected_item_ids):
            affected_item = db.query(models.Item).filter(models.Item.id == iid).with_for_update().first()
            if affected_item:
                sync_item_expiry_from_latest_purchase(db, affected_item)

        db.commit()
        db.refresh(db_purchase)
        return {**serialize_purchase(db_purchase), "success": True}
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        db.rollback()
        logger.error(f"Failed to update purchase {purchase_id}: {str(e)}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"Failed to update purchase: {str(e)}")

@router.delete("/purchases/{purchase_id}", dependencies=[Depends(require_admin)])
def delete_purchase(purchase_id: int, request: Request = None, db: Session = Depends(get_db)):
    from backend.api.people import calculate_actual_customer_balance, calculate_actual_vendor_balance
    acting_user = get_current_user(request, db) if request else None
    try:
        db_purchase = db.query(models.Purchase).filter(models.Purchase.id == purchase_id).with_for_update().first()
        if not db_purchase:
            raise HTTPException(status_code=404, detail="Purchase not found")

        old_total = round2(db_purchase.total_amount)
        old_paid = round2(db_purchase.paid_amount)
        old_bank_paid = round2(db_purchase.bank_paid or 0)
        old_cash_paid = old_paid - old_bank_paid
        prev_purchase_snapshot = serialize_purchase(db_purchase)

        affected_vendor_ids = {db_purchase.vendor_id} if db_purchase.vendor_id else set()
        affected_customer_ids = {db_purchase.customer_id} if db_purchase.customer_id else set()

        # 1. Clean up any linked Purchase Returns first so no orphaned return records remain
        linked_returns = db.query(models.PurchaseReturn).filter(models.PurchaseReturn.purchase_id == purchase_id).with_for_update().all()
        for db_ret in linked_returns:
            if db_ret.vendor_id:
                affected_vendor_ids.add(db_ret.vendor_id)
            if db_ret.customer_id:
                affected_customer_ids.add(db_ret.customer_id)
            ret_amt = round2(db_ret.total_amount)
            ret_cash = round2(getattr(db_ret, "cash_paid", 0) or 0)
            ret_bank = round2(getattr(db_ret, "bank_paid", 0) or 0)
            ret_method = getattr(db_ret, "refund_method", "credit") or "credit"
            if ret_cash == 0 and ret_bank == 0:
                if ret_method == "cash":
                    ret_cash = ret_amt
                elif ret_method == "bank":
                    ret_bank = ret_amt
            for rit in sorted(db_ret.items, key=lambda x: x.item_id):
                db_item = db.query(models.Item).filter(models.Item.id == rit.item_id).with_for_update().first()
                if db_item:
                    record_inventory_movement(
                        db, db_item, round2(rit.quantity),
                        movement_type="PURCHASE_RETURN_CANCEL",
                        reference_type="purchase_return",
                        reference_id=db_ret.id,
                        notes=f"Revert Purchase Return #{db_ret.id} on Purchase #{purchase_id} delete",
                    )
            if ret_cash > 0:
                cash = db.query(models.CashBalance).with_for_update().first()
                if cash:
                    cash.balance = round2(cash.balance) - ret_cash
            if ret_bank > 0 and db_ret.bank_account_id:
                bank = db.query(models.BankAccount).filter(models.BankAccount.id == db_ret.bank_account_id).with_for_update().first()
                if bank:
                    bank.balance = round2(bank.balance) - ret_bank
            db.query(models.FinancialTransaction).filter(
                models.FinancialTransaction.reference_id == db_ret.id,
                models.FinancialTransaction.reference_type == "purchase_return"
            ).delete()
            db.query(models.PurchaseReturnItem).filter(models.PurchaseReturnItem.return_id == db_ret.id).delete()
            db.delete(db_ret)

        # 2. Revert item stock (deduct what was added, sorted to prevent deadlocks)
        affected_item_ids = {old_item.item_id for old_item in db_purchase.items}
        for old_item in sorted(db_purchase.items, key=lambda x: x.item_id):
            it = db.query(models.Item).filter(models.Item.id == old_item.item_id).with_for_update().first()
            if it:
                record_inventory_movement(
                    db, it, -round2(old_item.quantity),
                    movement_type="PURCHASE_CANCEL",
                    reference_type="purchase",
                    reference_id=purchase_id,
                    notes=f"Deduct stock on Purchase #{purchase_id} delete",
                )

        # 3. Revert payments (give cash / bank back)
        if old_cash_paid > 0:
            cash = db.query(models.CashBalance).with_for_update().first()
            if cash:
                cash.balance = round2(cash.balance) + old_cash_paid
        if old_bank_paid > 0 and db_purchase.bank_account_id:
            bank = db.query(models.BankAccount).filter(models.BankAccount.id == db_purchase.bank_account_id).with_for_update().first()
            if bank:
                bank.balance = round2(bank.balance) + old_bank_paid

        # 4. Delete financial transactions, purchase items, and purchase header
        db.query(models.FinancialTransaction).filter(
            models.FinancialTransaction.reference_id == purchase_id,
            models.FinancialTransaction.reference_type == "purchase"
        ).delete()
        db.query(models.PurchaseItem).filter(models.PurchaseItem.purchase_id == purchase_id).delete()
        db.delete(db_purchase)
        db.flush()

        # Recalculate expiry_date for affected items from their previous valid purchase entry
        for iid in sorted(affected_item_ids):
            affected_item = db.query(models.Item).filter(models.Item.id == iid).with_for_update().first()
            if affected_item:
                sync_item_expiry_from_latest_purchase(db, affected_item)

        # 5. Recompute exact vendor / customer pending balances from remaining records + opening_balance
        for vid in affected_vendor_ids:
            vend = db.query(models.Vendor).filter(models.Vendor.id == vid).with_for_update().first()
            if vend:
                vend.pending_balance = calculate_actual_vendor_balance(vid, db)
        for cid in affected_customer_ids:
            cust = db.query(models.Customer).filter(models.Customer.id == cid).with_for_update().first()
            if cust:
                cust.pending_balance = calculate_actual_customer_balance(cid, db)

        # Record tamper-evident audit log (sequences are never reset on deletion — CON-01)
        record_audit_log(
            db=db,
            operation_type="CANCEL",
            record_type="purchase",
            record_id=purchase_id,
            acting_user=acting_user,
            previous_state=prev_purchase_snapshot,
            financial_impact=float(old_total),
            outcome="SUCCESS",
            reason=f"Admin cancelled Purchase #{purchase_id}; related data cleared, stock deducted, serial freed",
            client_ip=request.client.host if request and request.client else None
        )

        db.commit()

        return {"success": True, "message": f"Purchase #{purchase_id} deleted, related data cleared, and serial freed"}
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        db.rollback()
        logger.error(f"Failed to delete purchase {purchase_id}: {str(e)}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"Failed to delete purchase: {str(e)}")

# --- Cashbook ---

@router.get("/cashbook")
def get_cashbook(
    date: Optional[str] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    db: Session = Depends(get_db)
):
    query = db.query(models.FinancialTransaction).filter(models.FinancialTransaction.account_type == "cash")
    if start_date:
        query = query.filter(models.FinancialTransaction.date >= start_date)
    if end_date:
        query = query.filter(models.FinancialTransaction.date <= end_date)
    
    transactions = query.order_by(models.FinancialTransaction.date.desc()).all()
    
    cash = db.query(models.CashBalance).first()
    return {
        "balance": cash.balance if cash else 0,
        "transactions": transactions
    }

# --- Day Closing ---

@router.post("/day-closings", response_model=schemas.DayClosing)
def save_day_closing(closing: schemas.DayClosingCreate, db: Session = Depends(get_db)):
    from sqlalchemy.exc import IntegrityError
    db_closing = models.DayClosing(**closing.model_dump())
    db.add(db_closing)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Day closing for this business date already exists.")
    db.refresh(db_closing)
    return db_closing

