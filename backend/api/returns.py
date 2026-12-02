from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session
from sqlalchemy import func
from decimal import Decimal, ROUND_HALF_UP
from typing import List, Optional, Dict, Any
from datetime import datetime

from backend.database import get_db
from backend import models
from backend.api.auth import require_admin
from backend.services.financial_service import record_inventory_movement

router = APIRouter(tags=["Returns & Customer Refunds"])

def round2(value):
    if value is None:
        return Decimal('0.00')
    return Decimal(str(value)).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)

# ==========================================
# 1. Sale Returns
# ==========================================

@router.get("/sales/{sale_id}/returnable-items")
def get_sale_returnable_items(sale_id: int, db: Session = Depends(get_db)):
    """
    Retrieve original purchased items and compute remaining returnable quantities
    for an invoice, preventing over-returns and validating previous returns.
    """
    sale = db.query(models.Sale).filter(models.Sale.id == sale_id).first()
    if not sale:
        raise HTTPException(status_code=404, detail="Sale invoice not found")

    existing_returns = db.query(models.SaleReturn).filter(models.SaleReturn.sale_id == sale_id).all()
    already_returned_by_item: Dict[int, Decimal] = {}
    total_returned_amount = Decimal('0')
    for ret in existing_returns:
        total_returned_amount += round2(ret.total_amount)
        for ri in ret.items:
            already_returned_by_item[ri.item_id] = already_returned_by_item.get(ri.item_id, Decimal('0')) + round2(ri.quantity)

    items_res = []
    total_sold_qty = Decimal('0')
    total_returned_qty = Decimal('0')

    for si in sale.items:
        sold_qty = round2(si.quantity)
        total_sold_qty += sold_qty
        already_ret = already_returned_by_item.get(si.item_id, Decimal('0'))
        total_returned_qty += already_ret
        returnable_qty = max(Decimal('0'), sold_qty - already_ret)

        items_res.append({
            "itemId": si.item_id,
            "itemName": si.item.name if si.item else f"Item #{si.item_id}",
            "itemNameUrdu": (si.item.name_urdu or "") if si.item else "",
            "soldQuantity": float(sold_qty),
            "alreadyReturnedQuantity": float(already_ret),
            "returnableQuantity": float(returnable_qty),
            "rate": float(si.rate),
            "total": float(si.total),
            "primaryUnit": si.item.primary_unit if si.item else "unit",
            "secondaryUnit": si.item.secondary_unit if si.item else "piece",
            "unitsInPrimary": si.item.units_in_primary if si.item else 1,
        })

    if total_returned_qty <= 0:
        status_str = "Not Returned"
    elif total_returned_qty >= total_sold_qty:
        status_str = "Fully Returned"
    else:
        status_str = "Partially Returned"

    unpaid_balance = max(Decimal('0'), (sale.total_amount - (sale.discount or Decimal('0'))) - sale.paid_amount)

    return {
        "saleId": sale.id,
        "receiptNumber": sale.id,
        "date": sale.date.isoformat() if sale.date else None,
        "customerId": sale.customer_id,
        "customerName": sale.customer.name if sale.customer else "Walk-in Customer",
        "customerPhone": sale.customer.phone if sale.customer else "",
        "totalAmount": float(sale.total_amount),
        "discount": float(sale.discount or 0),
        "paidAmount": float(sale.paid_amount or 0),
        "unpaidBalance": float(unpaid_balance),
        "returnStatus": status_str,
        "totalReturnedAmount": float(total_returned_amount),
        "items": items_res
    }

@router.get("/sale-returns")
def get_sale_returns(
    start_date: Optional[str] = Query(None, alias="startDate"),
    end_date: Optional[str] = Query(None, alias="endDate"),
    db: Session = Depends(get_db)
):
    query = db.query(models.SaleReturn)
    if isinstance(start_date, str) and start_date.strip():
        query = query.filter(models.SaleReturn.date >= start_date.strip())
    if isinstance(end_date, str) and end_date.strip():
        query = query.filter(models.SaleReturn.date <= f"{end_date.strip()} 23:59:59")
        
    returns = query.order_by(models.SaleReturn.id.desc()).all()
    result = []
    for r in returns:
        items = []
        for it in r.items:
            items.append({
                "id": it.id,
                "itemId": it.item_id,
                "item_id": it.item_id,
                "itemName": it.item.name if it.item else "",
                "itemNameUrdu": (it.item.name_urdu or "") if it.item else "",
                "quantity": float(it.quantity),
                "rate": float(it.rate),
                "total": float(it.total)
            })
        result.append({
            "id": r.id,
            "saleId": r.sale_id,
            "customerId": r.customer_id,
            "customerName": r.customer.name if r.customer else "Walk-in",
            "date": r.date.isoformat() if r.date else None,
            "totalAmount": float(r.total_amount),
            "cashPaid": float(getattr(r, "cash_paid", 0) or 0),
            "bankPaid": float(getattr(r, "bank_paid", 0) or 0),
            "refundMethod": getattr(r, "refund_method", "credit") or "credit",
            "bankAccountId": r.bank_account_id,
            "notes": r.notes or "",
            "items": items
        })
    return result

@router.post("/sale-returns", status_code=status.HTTP_201_CREATED)
def create_sale_return(data: Dict[str, Any], db: Session = Depends(get_db)):
    items_data = data.get("items") or []
    if not items_data:
        raise HTTPException(status_code=400, detail="Return items cannot be empty")

    customer_id = data.get("customerId") or data.get("customer_id")
    vendor_id = data.get("vendorId") or data.get("vendor_id")
    sale_id = data.get("saleId") or data.get("sale_id")
    notes = data.get("notes") or "Sale Return"
    refund_method = str(data.get("refundMethod") or data.get("refund_method") or "").strip().lower()
    bank_account_id = data.get("bankAccountId") or data.get("bank_account_id")

    cash_paid = round2(data.get("cashPaid") or data.get("cash_paid") or 0)
    bank_paid = round2(data.get("bankPaid") or data.get("bank_paid") or 0)
    if cash_paid < 0 or bank_paid < 0:
        raise HTTPException(status_code=400, detail="Cash and bank refund amounts must be non-negative.")

    if bank_paid > 0 and not bank_account_id:
        raise HTTPException(status_code=400, detail="A bank account must be selected for bank refund.")

    try:
        db_sale = None
        if sale_id:
            db_sale = db.query(models.Sale).filter(models.Sale.id == sale_id).with_for_update().first()
            if not db_sale:
                raise HTTPException(status_code=404, detail=f"Sale Invoice #{sale_id} not found")
            if not customer_id and db_sale.customer_id:
                customer_id = db_sale.customer_id
            if not vendor_id and db_sale.vendor_id:
                vendor_id = db_sale.vendor_id

        # Calculate already returned quantities for this sale
        existing_returned_by_item: Dict[int, Decimal] = {}
        if db_sale:
            existing_returns = db.query(models.SaleReturn).filter(models.SaleReturn.sale_id == sale_id).all()
            for ret in existing_returns:
                for ri in ret.items:
                    existing_returned_by_item[ri.item_id] = existing_returned_by_item.get(ri.item_id, Decimal('0')) + round2(ri.quantity)

        # Create SaleReturn header
        db_return = models.SaleReturn(
            sale_id=sale_id,
            customer_id=customer_id,
            vendor_id=vendor_id,
            total_amount=Decimal('0'),
            cash_paid=cash_paid,
            bank_paid=bank_paid,
            refund_method=refund_method,
            bank_account_id=bank_account_id if (bank_paid > 0 or refund_method == "bank") else None,
            notes=notes,
            date=datetime.now()
        )
        db.add(db_return)
        db.flush()

        calculated_total = Decimal('0')
        lines_to_add = []

        for it in sorted(items_data, key=lambda x: int(x.get("itemId") or x.get("item_id") or 0)):
            item_id = it.get("itemId") or it.get("item_id")
            qty = round2(it.get("quantity") or 0)
            if qty <= 0:
                continue

            rate = round2(it.get("rate") or 0)
            is_damaged = bool(it.get("isDamaged") or it.get("is_damaged") or it.get("damaged") or it.get("isWaste") or it.get("is_waste"))

            # Lock Item
            db_item = db.query(models.Item).filter(models.Item.id == item_id).with_for_update().first()
            if not db_item:
                raise HTTPException(status_code=400, detail=f"Item {item_id} not found")

            # Validate against original sale if linked
            if db_sale:
                sale_line = next((line for line in db_sale.items if line.item_id == item_id), None)
                if not sale_line:
                    raise HTTPException(status_code=400, detail=f"Item '{db_item.name}' was not part of Sale Invoice #{sale_id}.")

                already_ret = existing_returned_by_item.get(item_id, Decimal('0'))
                available_to_return = round2(sale_line.quantity - already_ret)
                if qty > available_to_return:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Cannot return {qty} of '{db_item.name}'. Originally purchased: {sale_line.quantity}, already returned: {already_ret}, maximum returnable: {available_to_return}."
                    )
                if rate <= 0:
                    rate = round2(sale_line.rate)
                else:
                    rate = min(rate, round2(sale_line.rate))
                # Apply pro-rata invoice discount so discounted sales cannot be returned at full price
                sale_gross = round2(db_sale.total_amount or 0)
                sale_disc = round2(db_sale.discount or 0)
                if sale_gross > 0 and sale_disc > 0:
                    ratio = max(Decimal("0.0000"), (sale_gross - sale_disc) / sale_gross)
                    rate = (rate * ratio).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            else:
                if rate <= 0:
                    rate = round2(db_item.sale_price_1)

            line_total = round2(qty * rate)
            calculated_total += line_total

            # Stock Adjustment
            if not is_damaged:
                record_inventory_movement(
                    db, db_item, qty,
                    movement_type="SALE_RETURN",
                    reference_type="sale_return",
                    reference_id=db_return.id,
                    notes=f"Sale Return #{db_return.id}",
                )

            db_line = models.SaleReturnItem(
                return_id=db_return.id,
                item_id=item_id,
                quantity=qty,
                rate=rate,
                total=line_total,
                is_damaged=is_damaged,
            )
            lines_to_add.append(db_line)

        if not lines_to_add:
            raise HTTPException(status_code=400, detail="No valid return items with quantity > 0 provided.")

        db.add_all(lines_to_add)
        total_amount = calculated_total
        db_return.total_amount = total_amount

        # Support split refund amounts (from cashPaid & bankPaid) or legacy refund_method
        has_explicit_paid = (cash_paid > 0 or bank_paid > 0)
        if not has_explicit_paid and refund_method in ["cash", "bank"]:
            if refund_method == "cash":
                cash_paid = total_amount
            elif refund_method == "bank":
                bank_paid = total_amount

        total_paid_out = cash_paid + bank_paid
        if total_paid_out > total_amount:
            raise HTTPException(status_code=400, detail="Total refund payout (cash + bank) cannot exceed return total amount.")
        remaining_credit = total_amount - total_paid_out

        # Walk-in returns cannot hold store credit; default remaining amount to cash payout
        if not has_explicit_paid and not customer_id and not vendor_id and remaining_credit > 0:
            cash_paid = round2(cash_paid + remaining_credit)
            remaining_credit = Decimal('0')

        # Determine effective refund_method
        if cash_paid > 0 and bank_paid > 0:
            eff_method = "split"
        elif bank_paid > 0 and cash_paid == 0 and remaining_credit == 0:
            eff_method = "bank"
        elif cash_paid > 0 and bank_paid == 0 and remaining_credit == 0:
            eff_method = "cash"
        else:
            eff_method = "credit"
        db_return.refund_method = eff_method
        db_return.cash_paid = cash_paid
        db_return.bank_paid = bank_paid

        # 1. Update Cash Balance
        if cash_paid > 0:
            cash = db.query(models.CashBalance).with_for_update().first()
            if not cash:
                cash = models.CashBalance(balance=0)
                db.add(cash)
                db.flush()
            cash.balance = round2(cash.balance) - cash_paid

            ft_cash = models.FinancialTransaction(
                account_type="cash",
                transaction_type="sale_return",
                amount=cash_paid,
                description=f"Sale return #{db_return.id} cash payout: {notes}",
                reference_id=db_return.id,
                reference_type="sale_return",
                customer_id=customer_id,
                vendor_id=vendor_id
            )
            db.add(ft_cash)

        # 2. Update Bank Account
        if bank_paid > 0 and bank_account_id:
            bank = db.query(models.BankAccount).filter(models.BankAccount.id == bank_account_id).with_for_update().first()
            if bank:
                bank.balance = round2(bank.balance) - bank_paid
            db_return.bank_account_id = bank_account_id

            ft_bank = models.FinancialTransaction(
                account_type="bank",
                bank_account_id=bank_account_id,
                transaction_type="sale_return",
                amount=bank_paid,
                description=f"Sale return #{db_return.id} bank payout: {notes}",
                reference_id=db_return.id,
                reference_type="sale_return",
                customer_id=customer_id,
                vendor_id=vendor_id
            )
            db.add(ft_bank)

        # 3. Update Customer / Vendor pending balance with remaining credit
        if remaining_credit != 0:
            if customer_id:
                cust = db.query(models.Customer).filter(models.Customer.id == customer_id).with_for_update().first()
                if cust:
                    cust.pending_balance = round2(cust.pending_balance) - remaining_credit
            elif vendor_id:
                vend = db.query(models.Vendor).filter(models.Vendor.id == vendor_id).with_for_update().first()
                if vend:
                    vend.pending_balance = round2(vend.pending_balance) + remaining_credit

            ft_credit = models.FinancialTransaction(
                account_type="vendor_credit" if vendor_id else "customer_credit",
                transaction_type="sale_return",
                amount=remaining_credit,
                description=f"Sale return #{db_return.id} store credit: {notes}",
                reference_id=db_return.id,
                reference_type="sale_return",
                customer_id=customer_id,
                vendor_id=vendor_id
            )
            db.add(ft_credit)
        elif not has_explicit_paid and not customer_id and not vendor_id:
            # Fallback for walk-in if no cash/bank specified: default cash payout
            cash = db.query(models.CashBalance).with_for_update().first()
            if not cash:
                cash = models.CashBalance(balance=0)
                db.add(cash)
                db.flush()
            cash.balance = round2(cash.balance) - total_amount
            db_return.cash_paid = total_amount
            db_return.refund_method = "cash"

            ft_cash = models.FinancialTransaction(
                account_type="cash",
                transaction_type="sale_return",
                amount=total_amount,
                description=f"Sale return #{db_return.id} cash payout: {notes}",
                reference_id=db_return.id,
                reference_type="sale_return",
                customer_id=customer_id,
                vendor_id=vendor_id
            )
            db.add(ft_cash)

        db.commit()
        db.refresh(db_return)
        return {
            "id": db_return.id,
            "success": True,
            "saleId": sale_id,
            "totalAmount": float(total_amount),
            "cashPaid": float(db_return.cash_paid or 0),
            "bankPaid": float(db_return.bank_paid or 0),
            "refundMethod": db_return.refund_method
        }
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Failed to record sale return: {str(e)}")

# ==========================================
# 2. Purchase Returns
# ==========================================

@router.get("/purchase-returns")
def get_purchase_returns(
    start_date: Optional[str] = Query(None, alias="startDate"),
    end_date: Optional[str] = Query(None, alias="endDate"),
    db: Session = Depends(get_db)
):
    query = db.query(models.PurchaseReturn)
    if isinstance(start_date, str) and start_date.strip():
        query = query.filter(models.PurchaseReturn.date >= start_date.strip())
    if isinstance(end_date, str) and end_date.strip():
        query = query.filter(models.PurchaseReturn.date <= f"{end_date.strip()} 23:59:59")
        
    returns = query.order_by(models.PurchaseReturn.id.desc()).all()
    result = []
    for r in returns:
        items = []
        for it in r.items:
            items.append({
                "id": it.id,
                "itemId": it.item_id,
                "item_id": it.item_id,
                "itemName": it.item.name if it.item else "",
                "itemNameUrdu": (it.item.name_urdu or "") if it.item else "",
                "quantity": float(it.quantity),
                "cost": float(it.cost),
                "total": float(it.total)
            })
        result.append({
            "id": r.id,
            "purchaseId": r.purchase_id,
            "vendorId": r.vendor_id,
            "vendorName": r.vendor.name if r.vendor else "Unknown Vendor",
            "date": r.date.isoformat() if r.date else None,
            "totalAmount": float(r.total_amount),
            "cashPaid": float(getattr(r, "cash_paid", 0) or 0),
            "bankPaid": float(getattr(r, "bank_paid", 0) or 0),
            "refundMethod": getattr(r, "refund_method", "credit") or "credit",
            "bankAccountId": r.bank_account_id,
            "notes": r.notes or "",
            "items": items
        })
    return result

@router.post("/purchase-returns", status_code=status.HTTP_201_CREATED)
def create_purchase_return(data: Dict[str, Any], db: Session = Depends(get_db)):
    items_data = data.get("items") or []
    if not items_data:
        raise HTTPException(status_code=400, detail="Return items cannot be empty")

    vendor_id = data.get("vendorId") or data.get("vendor_id")
    customer_id = data.get("customerId") or data.get("customer_id")
    purchase_id = data.get("purchaseId") or data.get("purchase_id")
    notes = data.get("notes") or "Purchase Return"
    refund_method = str(data.get("refundMethod") or data.get("refund_method") or "").strip().lower()
    bank_account_id = data.get("bankAccountId") or data.get("bank_account_id")
    total_amount = round2(data.get("totalAmount") or data.get("total_amount") or 0)

    cash_paid = round2(data.get("cashPaid") or data.get("cash_paid") or 0)
    bank_paid = round2(data.get("bankPaid") or data.get("bank_paid") or 0)
    if cash_paid < 0 or bank_paid < 0:
        raise HTTPException(status_code=400, detail="Cash and bank refund amounts must be non-negative.")

    if bank_paid > 0 and not bank_account_id:
        raise HTTPException(status_code=400, detail="A bank account must be selected for bank refund.")

    try:
        if purchase_id:
            db_purch = db.query(models.Purchase).filter(models.Purchase.id == purchase_id).first()
            if db_purch:
                if not vendor_id and db_purch.vendor_id:
                    vendor_id = db_purch.vendor_id
                if not customer_id and db_purch.customer_id:
                    customer_id = db_purch.customer_id

        db_return = models.PurchaseReturn(
            purchase_id=purchase_id,
            vendor_id=vendor_id,
            customer_id=customer_id,
            total_amount=total_amount,
            cash_paid=cash_paid,
            bank_paid=bank_paid,
            refund_method=refund_method,
            bank_account_id=bank_account_id if (bank_paid > 0 or refund_method == "bank") else None,
            notes=notes,
            date=datetime.now()
        )
        db.add(db_return)
        db.flush()

        calculated_total = Decimal('0')
        for it in sorted(items_data, key=lambda x: int(x.get("itemId") or x.get("item_id") or 0)):
            item_id = it.get("itemId") or it.get("item_id")
            qty = round2(it.get("quantity") or 0)
            cost = round2(it.get("cost") or 0)
            line_total = round2(qty * cost)
            calculated_total += line_total

            # Deduct returned stock with lock
            db_item = db.query(models.Item).filter(models.Item.id == item_id).with_for_update().first()
            if not db_item:
                raise HTTPException(status_code=400, detail=f"Item {item_id} not found")
            record_inventory_movement(
                db, db_item, -qty,
                movement_type="PURCHASE_RETURN",
                reference_type="purchase_return",
                reference_id=db_return.id,
                notes=f"Purchase Return #{db_return.id}",
            )

            db_line = models.PurchaseReturnItem(
                return_id=db_return.id,
                item_id=item_id,
                quantity=qty,
                cost=cost,
                total=line_total
            )
            db.add(db_line)

        # Always compute purchase return total server-side from line items
        total_amount = calculated_total
        db_return.total_amount = total_amount

        # Support split refund amounts (from cashPaid & bankPaid) or legacy refund_method
        has_explicit_paid = (cash_paid > 0 or bank_paid > 0)
        if not has_explicit_paid and refund_method in ["cash", "bank"]:
            if refund_method == "cash":
                cash_paid = total_amount
            elif refund_method == "bank":
                bank_paid = total_amount

        total_received = cash_paid + bank_paid
        if total_received > total_amount:
            raise HTTPException(status_code=400, detail="Total refund received (cash + bank) cannot exceed return total amount.")
        remaining_credit = total_amount - total_received

        # Walk-in purchase returns cannot hold vendor credit; default remaining amount to cash receipt
        if not has_explicit_paid and not vendor_id and not customer_id and remaining_credit > 0:
            cash_paid = round2(cash_paid + remaining_credit)
            remaining_credit = Decimal('0')

        if cash_paid > 0 and bank_paid > 0:
            eff_method = "split"
        elif bank_paid > 0 and cash_paid == 0 and remaining_credit == 0:
            eff_method = "bank"
        elif cash_paid > 0 and bank_paid == 0 and remaining_credit == 0:
            eff_method = "cash"
        else:
            eff_method = "credit"
        db_return.refund_method = eff_method
        db_return.cash_paid = cash_paid
        db_return.bank_paid = bank_paid

        # 1. Update Cash Balance (vendor paid cash back to us)
        if cash_paid > 0:
            cash = db.query(models.CashBalance).with_for_update().first()
            if not cash:
                cash = models.CashBalance(balance=0)
                db.add(cash)
                db.flush()
            cash.balance = round2(cash.balance) + cash_paid

            ft_cash = models.FinancialTransaction(
                account_type="cash",
                transaction_type="purchase_return",
                amount=cash_paid,
                description=f"Purchase return #{db_return.id} cash received: {notes}".strip(),
                reference_id=db_return.id,
                reference_type="purchase_return",
                vendor_id=vendor_id,
                customer_id=customer_id
            )
            db.add(ft_cash)

        # 2. Update Bank Account (vendor paid into our bank)
        if bank_paid > 0 and bank_account_id:
            bank = db.query(models.BankAccount).filter(models.BankAccount.id == bank_account_id).with_for_update().first()
            if bank:
                bank.balance = round2(bank.balance) + bank_paid
            db_return.bank_account_id = bank_account_id

            ft_bank = models.FinancialTransaction(
                account_type="bank",
                bank_account_id=bank_account_id,
                transaction_type="purchase_return",
                amount=bank_paid,
                description=f"Purchase return #{db_return.id} bank transfer received: {notes}".strip(),
                reference_id=db_return.id,
                reference_type="purchase_return",
                vendor_id=vendor_id,
                customer_id=customer_id
            )
            db.add(ft_bank)

        # 3. Update Vendor / Customer pending balance with remaining credit
        if remaining_credit != 0:
            if vendor_id:
                vendor = db.query(models.Vendor).filter(models.Vendor.id == vendor_id).with_for_update().first()
                if vendor:
                    vendor.pending_balance = round2(vendor.pending_balance) - remaining_credit
            elif customer_id:
                customer = db.query(models.Customer).filter(models.Customer.id == customer_id).with_for_update().first()
                if customer:
                    customer.pending_balance = round2(customer.pending_balance) + remaining_credit

            ft_credit = models.FinancialTransaction(
                account_type="customer_credit" if customer_id else "vendor_credit",
                transaction_type="purchase_return",
                amount=remaining_credit,
                description=f"Purchase return #{db_return.id} vendor credit: {notes}".strip(),
                reference_id=db_return.id,
                reference_type="purchase_return",
                vendor_id=vendor_id,
                customer_id=customer_id
            )
            db.add(ft_credit)
        elif not has_explicit_paid and not vendor_id and not customer_id:
            # Fallback for walk-in if no cash/bank specified: default cash receipt
            cash = db.query(models.CashBalance).with_for_update().first()
            if not cash:
                cash = models.CashBalance(balance=0)
                db.add(cash)
                db.flush()
            cash.balance = round2(cash.balance) + total_amount
            db_return.cash_paid = total_amount
            db_return.refund_method = "cash"

            ft_cash = models.FinancialTransaction(
                account_type="cash",
                transaction_type="purchase_return",
                amount=total_amount,
                description=f"Purchase return #{db_return.id} cash received: {notes}".strip(),
                reference_id=db_return.id,
                reference_type="purchase_return",
                vendor_id=vendor_id,
                customer_id=customer_id
            )
            db.add(ft_cash)

        db.commit()
        db.refresh(db_return)
        return {
            "id": db_return.id,
            "success": True,
            "totalAmount": float(total_amount),
            "cashPaid": float(db_return.cash_paid or 0),
            "bankPaid": float(db_return.bank_paid or 0),
            "refundMethod": db_return.refund_method
        }
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Failed to record purchase return: {str(e)}")

@router.get("/sale-returns/{return_id}")
def get_sale_return(return_id: int, db: Session = Depends(get_db)):
    db_ret = db.query(models.SaleReturn).filter(models.SaleReturn.id == return_id).first()
    if not db_ret:
        raise HTTPException(status_code=404, detail="Sale return not found")
    items = []
    for it in db_ret.items:
        items.append({
            "id": it.id,
            "itemId": it.item_id,
            "item_id": it.item_id,
            "itemName": it.item.name if it.item else "",
            "itemNameUrdu": (it.item.name_urdu or "") if it.item else "",
            "quantity": float(it.quantity),
            "rate": float(it.rate),
            "total": float(it.total)
        })
    return {
        "id": db_ret.id,
        "saleId": db_ret.sale_id,
        "customerId": db_ret.customer_id,
        "vendorId": db_ret.vendor_id,
        "customerName": db_ret.customer.name if db_ret.customer else (db_ret.vendor.name if db_ret.vendor else "Walk-in"),
        "date": db_ret.date.isoformat() if db_ret.date else None,
        "totalAmount": float(db_ret.total_amount),
        "refundMethod": getattr(db_ret, "refund_method", "credit") or "credit",
        "bankAccountId": db_ret.bank_account_id,
        "notes": db_ret.notes or "",
        "items": items
    }

@router.put("/sale-returns/{return_id}")
def update_sale_return(return_id: int, data: Dict[str, Any], db: Session = Depends(get_db)):
    db_ret = db.query(models.SaleReturn).filter(models.SaleReturn.id == return_id).with_for_update().first()
    if not db_ret:
        raise HTTPException(status_code=404, detail=f"Sale return #{return_id} not found")

    items_data = data.get("items") or []
    if not items_data:
        raise HTTPException(status_code=400, detail="Return items cannot be empty")

    customer_id = data.get("customerId") or data.get("customer_id")
    vendor_id = data.get("vendorId") or data.get("vendor_id")
    notes = data.get("notes") if "notes" in data else db_ret.notes
    refund_method = str(data.get("refundMethod") or data.get("refund_method") or db_ret.refund_method or "").strip().lower()
    bank_account_id = data.get("bankAccountId") or data.get("bank_account_id") or db_ret.bank_account_id

    cash_paid = round2(data.get("cashPaid") or data.get("cash_paid") or 0)
    bank_paid = round2(data.get("bankPaid") or data.get("bank_paid") or 0)
    if cash_paid < 0 or bank_paid < 0:
        raise HTTPException(status_code=400, detail="Cash and bank refund amounts must be non-negative.")

    if bank_paid > 0 and not bank_account_id:
        raise HTTPException(status_code=400, detail="A bank account must be selected for bank transfer refund.")

    try:
        # Step 1: Reverse previous return's inventory effect (sorted to prevent deadlocks)
        for it in sorted(db_ret.items, key=lambda x: x.item_id):
            if getattr(it, "is_damaged", False):
                continue
            db_item = db.query(models.Item).filter(models.Item.id == it.item_id).with_for_update().first()
            if db_item:
                record_inventory_movement(
                    db, db_item, -round2(it.quantity),
                    movement_type="SALE_RETURN_UPDATE_REVERT",
                    reference_type="sale_return",
                    reference_id=return_id,
                    notes=f"Revert stock on Sale Return #{return_id} update",
                )

        # Step 2: Reverse previous return's financial effect
        old_amt = round2(db_ret.total_amount)
        old_cash = round2(getattr(db_ret, "cash_paid", 0) or 0)
        old_bank = round2(getattr(db_ret, "bank_paid", 0) or 0)
        old_refund_method = getattr(db_ret, "refund_method", "credit") or "credit"

        if old_cash == 0 and old_bank == 0:
            if old_refund_method == "cash":
                old_cash = old_amt
            elif old_refund_method == "bank":
                old_bank = old_amt

        old_remaining = old_amt - (old_cash + old_bank)

        if old_cash > 0:
            cash = db.query(models.CashBalance).with_for_update().first()
            if cash:
                cash.balance = round2(cash.balance) + old_cash
        if old_bank > 0 and db_ret.bank_account_id:
            bank = db.query(models.BankAccount).filter(models.BankAccount.id == db_ret.bank_account_id).with_for_update().first()
            if bank:
                bank.balance = round2(bank.balance) + old_bank
        if old_remaining != 0:
            if db_ret.customer_id:
                cust = db.query(models.Customer).filter(models.Customer.id == db_ret.customer_id).with_for_update().first()
                if cust:
                    cust.pending_balance = round2(cust.pending_balance) + old_remaining
            elif db_ret.vendor_id:
                vend = db.query(models.Vendor).filter(models.Vendor.id == db_ret.vendor_id).with_for_update().first()
                if vend:
                    vend.pending_balance = round2(vend.pending_balance) - old_remaining

        # Remove previous financial transactions for this return
        db.query(models.FinancialTransaction).filter(
            models.FinancialTransaction.reference_id == return_id,
            models.FinancialTransaction.reference_type == "sale_return"
        ).delete()

        # Step 3: Remove old items
        db.query(models.SaleReturnItem).filter(models.SaleReturnItem.return_id == return_id).delete()

        # Step 4: Validate and add new return items + apply new stock adjustments
        calculated_total = Decimal('0')
        lines_to_add = []

        for it in sorted(items_data, key=lambda x: int(x.get("itemId") or x.get("item_id") or 0)):
            item_id = it.get("itemId") or it.get("item_id")
            qty = round2(it.get("quantity") or 0)
            if qty <= 0:
                continue

            rate = round2(it.get("rate") or 0)
            is_damaged = bool(it.get("isDamaged") or it.get("is_damaged") or it.get("damaged") or it.get("isWaste") or it.get("is_waste"))

            db_item = db.query(models.Item).filter(models.Item.id == item_id).with_for_update().first()
            if not db_item:
                raise HTTPException(status_code=400, detail=f"Item {item_id} not found")

            if rate <= 0:
                rate = round2(db_item.sale_price_1)

            line_total = round2(qty * rate)
            calculated_total += line_total

            if not is_damaged:
                record_inventory_movement(
                    db, db_item, qty,
                    movement_type="SALE_RETURN_UPDATE",
                    reference_type="sale_return",
                    reference_id=db_ret.id,
                    notes=f"Updated Sale Return #{db_ret.id}",
                )

            db_line = models.SaleReturnItem(
                return_id=db_ret.id,
                item_id=item_id,
                quantity=qty,
                rate=rate,
                total=line_total,
                is_damaged=is_damaged
            )
            lines_to_add.append(db_line)

        if not lines_to_add:
            raise HTTPException(status_code=400, detail="No valid return items with quantity > 0 provided.")

        db.add_all(lines_to_add)

        # Step 5: Update header fields
        new_amt = calculated_total
        db_ret.total_amount = new_amt
        if customer_id is not None:
            db_ret.customer_id = customer_id
        if vendor_id is not None:
            db_ret.vendor_id = vendor_id
        db_ret.notes = notes

        # Step 6: Apply new financial effect
        eff_customer_id = db_ret.customer_id
        eff_vendor_id = db_ret.vendor_id

        has_explicit_paid = (cash_paid > 0 or bank_paid > 0)
        if not has_explicit_paid and refund_method in ["cash", "bank"]:
            if refund_method == "cash":
                cash_paid = new_amt
            elif refund_method == "bank":
                bank_paid = new_amt

        total_paid_out = cash_paid + bank_paid
        remaining_credit = new_amt - total_paid_out

        if cash_paid > 0 and bank_paid > 0:
            eff_method = "split"
        elif bank_paid > 0 and cash_paid == 0 and remaining_credit == 0:
            eff_method = "bank"
        elif cash_paid > 0 and bank_paid == 0 and remaining_credit == 0:
            eff_method = "cash"
        else:
            eff_method = "credit"

        db_ret.refund_method = eff_method
        db_ret.cash_paid = cash_paid
        db_ret.bank_paid = bank_paid
        db_ret.bank_account_id = bank_account_id if (bank_paid > 0 or refund_method == "bank") else None

        if cash_paid > 0:
            cash = db.query(models.CashBalance).with_for_update().first()
            if not cash:
                cash = models.CashBalance(balance=0)
                db.add(cash)
                db.flush()
            cash.balance = round2(cash.balance) - cash_paid

            ft_cash = models.FinancialTransaction(
                account_type="cash",
                transaction_type="sale_return",
                amount=cash_paid,
                description=f"Sale return #{db_ret.id} cash payout: {notes}",
                reference_id=db_ret.id,
                reference_type="sale_return",
                customer_id=eff_customer_id,
                vendor_id=eff_vendor_id
            )
            db.add(ft_cash)

        if bank_paid > 0 and bank_account_id:
            bank = db.query(models.BankAccount).filter(models.BankAccount.id == bank_account_id).with_for_update().first()
            if bank:
                bank.balance = round2(bank.balance) - bank_paid

            ft_bank = models.FinancialTransaction(
                account_type="bank",
                bank_account_id=bank_account_id,
                transaction_type="sale_return",
                amount=bank_paid,
                description=f"Sale return #{db_ret.id} bank payout: {notes}",
                reference_id=db_ret.id,
                reference_type="sale_return",
                customer_id=eff_customer_id,
                vendor_id=eff_vendor_id
            )
            db.add(ft_bank)

        if remaining_credit != 0:
            if eff_customer_id:
                cust = db.query(models.Customer).filter(models.Customer.id == eff_customer_id).with_for_update().first()
                if cust:
                    cust.pending_balance = round2(cust.pending_balance) - remaining_credit
            elif eff_vendor_id:
                vend = db.query(models.Vendor).filter(models.Vendor.id == eff_vendor_id).with_for_update().first()
                if vend:
                    vend.pending_balance = round2(vend.pending_balance) + remaining_credit

            ft_credit = models.FinancialTransaction(
                account_type="vendor_credit" if eff_vendor_id else "customer_credit",
                transaction_type="sale_return",
                amount=remaining_credit,
                description=f"Sale return #{db_ret.id} store credit: {notes}",
                reference_id=db_ret.id,
                reference_type="sale_return",
                customer_id=eff_customer_id,
                vendor_id=eff_vendor_id
            )
            db.add(ft_credit)

        db.commit()
        db.refresh(db_ret)
        return {
            "id": db_ret.id,
            "success": True,
            "totalAmount": float(new_amt),
            "cashPaid": float(db_ret.cash_paid or 0),
            "bankPaid": float(db_ret.bank_paid or 0),
            "refundMethod": db_ret.refund_method
        }
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Failed to update sale return: {str(e)}")

# Sequence reset removed intentionally (CON-01)

@router.delete("/sale-returns/{return_id}", dependencies=[Depends(require_admin)])
def delete_sale_return(return_id: int, db: Session = Depends(get_db)):
    from backend.api.people import calculate_actual_customer_balance, calculate_actual_vendor_balance
    try:
        db_ret = db.query(models.SaleReturn).filter(models.SaleReturn.id == return_id).with_for_update().first()
        if not db_ret:
            raise HTTPException(status_code=404, detail="Sale return not found")

        affected_customer_id = db_ret.customer_id
        affected_vendor_id = db_ret.vendor_id

        amt = round2(db_ret.total_amount)
        cash_paid = round2(getattr(db_ret, "cash_paid", 0) or 0)
        bank_paid = round2(getattr(db_ret, "bank_paid", 0) or 0)
        refund_method = getattr(db_ret, "refund_method", "credit") or "credit"

        if cash_paid == 0 and bank_paid == 0:
            if refund_method == "cash":
                cash_paid = amt
            elif refund_method == "bank":
                bank_paid = amt

        for it in sorted(db_ret.items, key=lambda x: x.item_id):
            if getattr(it, "is_damaged", False):
                continue
            db_item = db.query(models.Item).filter(models.Item.id == it.item_id).with_for_update().first()
            if db_item:
                record_inventory_movement(
                    db, db_item, -round2(it.quantity),
                    movement_type="SALE_RETURN_CANCEL",
                    reference_type="sale_return",
                    reference_id=return_id,
                    notes=f"Revert stock on Sale Return #{return_id} delete",
                )

        if cash_paid > 0:
            cash = db.query(models.CashBalance).with_for_update().first()
            if cash:
                cash.balance = round2(cash.balance) + cash_paid
        if bank_paid > 0 and db_ret.bank_account_id:
            bank = db.query(models.BankAccount).filter(models.BankAccount.id == db_ret.bank_account_id).with_for_update().first()
            if bank:
                bank.balance = round2(bank.balance) + bank_paid

        db.query(models.FinancialTransaction).filter(
            models.FinancialTransaction.reference_id == return_id,
            models.FinancialTransaction.reference_type == "sale_return"
        ).delete()

        db.query(models.SaleReturnItem).filter(models.SaleReturnItem.return_id == return_id).delete()
        db.delete(db_ret)
        db.flush()

        if affected_customer_id:
            cust = db.query(models.Customer).filter(models.Customer.id == affected_customer_id).with_for_update().first()
            if cust:
                cust.pending_balance = calculate_actual_customer_balance(cust.id, db)
        if affected_vendor_id:
            vend = db.query(models.Vendor).filter(models.Vendor.id == affected_vendor_id).with_for_update().first()
            if vend:
                vend.pending_balance = calculate_actual_vendor_balance(vend.id, db)

        db.commit()
        return {"success": True, "message": f"Sale return #{return_id} deleted and related data cleared"}
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Failed to delete sale return: {str(e)}")

@router.get("/purchase-returns/{return_id}")
def get_purchase_return(return_id: int, db: Session = Depends(get_db)):
    db_ret = db.query(models.PurchaseReturn).filter(models.PurchaseReturn.id == return_id).first()
    if not db_ret:
        raise HTTPException(status_code=404, detail="Purchase return not found")
    items = []
    for it in db_ret.items:
        items.append({
            "id": it.id,
            "itemId": it.item_id,
            "item_id": it.item_id,
            "itemName": it.item.name if it.item else "",
            "itemNameUrdu": (it.item.name_urdu or "") if it.item else "",
            "quantity": float(it.quantity),
            "cost": float(it.cost),
            "total": float(it.total)
        })
    return {
        "id": db_ret.id,
        "purchaseId": db_ret.purchase_id,
        "vendorId": db_ret.vendor_id,
        "customerId": db_ret.customer_id,
        "vendorName": db_ret.vendor.name if db_ret.vendor else (db_ret.customer.name if db_ret.customer else "Walk-in Vendor"),
        "date": db_ret.date.isoformat() if db_ret.date else None,
        "totalAmount": float(db_ret.total_amount),
        "refundMethod": getattr(db_ret, "refund_method", "credit") or "credit",
        "bankAccountId": db_ret.bank_account_id,
        "notes": db_ret.notes or "",
        "items": items
    }

@router.put("/purchase-returns/{return_id}")
def update_purchase_return(return_id: int, data: Dict[str, Any], db: Session = Depends(get_db)):
    db_ret = db.query(models.PurchaseReturn).filter(models.PurchaseReturn.id == return_id).with_for_update().first()
    if not db_ret:
        raise HTTPException(status_code=404, detail=f"Purchase return #{return_id} not found")

    items_data = data.get("items") or []
    if not items_data:
        raise HTTPException(status_code=400, detail="Return items cannot be empty")

    vendor_id = data.get("vendorId") or data.get("vendor_id")
    customer_id = data.get("customerId") or data.get("customer_id")
    notes = data.get("notes") if "notes" in data else db_ret.notes
    refund_method = str(data.get("refundMethod") or data.get("refund_method") or db_ret.refund_method or "").strip().lower()
    bank_account_id = data.get("bankAccountId") or data.get("bank_account_id") or db_ret.bank_account_id

    cash_paid = round2(data.get("cashPaid") or data.get("cash_paid") or 0)
    bank_paid = round2(data.get("bankPaid") or data.get("bank_paid") or 0)
    if cash_paid < 0 or bank_paid < 0:
        raise HTTPException(status_code=400, detail="Cash and bank refund amounts must be non-negative.")

    if bank_paid > 0 and not bank_account_id:
        raise HTTPException(status_code=400, detail="A bank account must be selected for bank refund.")

    try:
        # Step 1: Reverse previous return's inventory effect (sorted to prevent deadlocks)
        for it in sorted(db_ret.items, key=lambda x: x.item_id):
            if getattr(it, "is_damaged", False):
                continue
            db_item = db.query(models.Item).filter(models.Item.id == it.item_id).with_for_update().first()
            if db_item:
                record_inventory_movement(
                    db, db_item, round2(it.quantity),
                    movement_type="PURCHASE_RETURN_UPDATE_REVERT",
                    reference_type="purchase_return",
                    reference_id=return_id,
                    notes=f"Revert stock on Purchase Return #{return_id} update",
                )

        # Step 2: Reverse previous return's financial effect
        old_amt = round2(db_ret.total_amount)
        old_cash = round2(getattr(db_ret, "cash_paid", 0) or 0)
        old_bank = round2(getattr(db_ret, "bank_paid", 0) or 0)
        old_refund_method = getattr(db_ret, "refund_method", "credit") or "credit"

        if old_cash == 0 and old_bank == 0:
            if old_refund_method == "cash":
                old_cash = old_amt
            elif old_refund_method == "bank":
                old_bank = old_amt

        old_remaining = old_amt - (old_cash + old_bank)

        if old_cash > 0:
            cash = db.query(models.CashBalance).with_for_update().first()
            if cash:
                cash.balance = round2(cash.balance) - old_cash
        if old_bank > 0 and db_ret.bank_account_id:
            bank = db.query(models.BankAccount).filter(models.BankAccount.id == db_ret.bank_account_id).with_for_update().first()
            if bank:
                bank.balance = round2(bank.balance) - old_bank
        if old_remaining != 0:
            if db_ret.vendor_id:
                vend = db.query(models.Vendor).filter(models.Vendor.id == db_ret.vendor_id).with_for_update().first()
                if vend:
                    vend.pending_balance = round2(vend.pending_balance) + old_remaining
            elif db_ret.customer_id:
                cust = db.query(models.Customer).filter(models.Customer.id == db_ret.customer_id).with_for_update().first()
                if cust:
                    cust.pending_balance = round2(cust.pending_balance) - old_remaining

        # Remove previous financial transactions for this purchase return
        db.query(models.FinancialTransaction).filter(
            models.FinancialTransaction.reference_id == return_id,
            models.FinancialTransaction.reference_type == "purchase_return"
        ).delete()

        # Step 3: Remove old items
        db.query(models.PurchaseReturnItem).filter(models.PurchaseReturnItem.return_id == return_id).delete()

        # Step 4: Validate and add new return items + apply new stock deductions
        calculated_total = Decimal('0')
        lines_to_add = []

        for it in sorted(items_data, key=lambda x: int(x.get("itemId") or x.get("item_id") or 0)):
            item_id = it.get("itemId") or it.get("item_id")
            qty = round2(it.get("quantity") or 0)
            if qty <= 0:
                continue

            cost = round2(it.get("cost") or it.get("rate") or 0)
            db_item = db.query(models.Item).filter(models.Item.id == item_id).with_for_update().first()
            if not db_item:
                raise HTTPException(status_code=400, detail=f"Item {item_id} not found")

            if cost <= 0:
                cost = round2(db_item.cost_price or 0)

            line_total = round2(qty * cost)
            calculated_total += line_total

            # Deduct stock for return to vendor
            record_inventory_movement(
                db, db_item, -qty,
                movement_type="PURCHASE_RETURN_UPDATE",
                reference_type="purchase_return",
                reference_id=db_ret.id,
                notes=f"Updated Purchase Return #{db_ret.id}",
            )

            db_line = models.PurchaseReturnItem(
                return_id=db_ret.id,
                item_id=item_id,
                quantity=qty,
                cost=cost,
                total=line_total
            )
            lines_to_add.append(db_line)

        if not lines_to_add:
            raise HTTPException(status_code=400, detail="No valid return items with quantity > 0 provided.")

        db.add_all(lines_to_add)

        # Step 5: Update header
        new_amt = calculated_total
        db_ret.total_amount = new_amt
        if vendor_id is not None:
            db_ret.vendor_id = vendor_id
        if customer_id is not None:
            db_ret.customer_id = customer_id
        db_ret.notes = notes

        # Step 6: Apply new financial effect
        eff_vendor_id = db_ret.vendor_id
        eff_customer_id = db_ret.customer_id

        has_explicit_paid = (cash_paid > 0 or bank_paid > 0)
        if not has_explicit_paid and refund_method in ["cash", "bank"]:
            if refund_method == "cash":
                cash_paid = new_amt
            elif refund_method == "bank":
                bank_paid = new_amt

        total_received = cash_paid + bank_paid
        remaining_credit = new_amt - total_received

        if cash_paid > 0 and bank_paid > 0:
            eff_method = "split"
        elif bank_paid > 0 and cash_paid == 0 and remaining_credit == 0:
            eff_method = "bank"
        elif cash_paid > 0 and bank_paid == 0 and remaining_credit == 0:
            eff_method = "cash"
        else:
            eff_method = "credit"

        db_ret.refund_method = eff_method
        db_ret.cash_paid = cash_paid
        db_ret.bank_paid = bank_paid
        db_ret.bank_account_id = bank_account_id if (bank_paid > 0 or refund_method == "bank") else None

        if cash_paid > 0:
            cash = db.query(models.CashBalance).with_for_update().first()
            if not cash:
                cash = models.CashBalance(balance=0)
                db.add(cash)
                db.flush()
            cash.balance = round2(cash.balance) + cash_paid

            ft_cash = models.FinancialTransaction(
                account_type="cash",
                transaction_type="purchase_return",
                amount=cash_paid,
                description=f"Purchase return #{db_ret.id} cash received: {notes}".strip(),
                reference_id=db_ret.id,
                reference_type="purchase_return",
                vendor_id=eff_vendor_id,
                customer_id=eff_customer_id
            )
            db.add(ft_cash)

        if bank_paid > 0 and bank_account_id:
            bank = db.query(models.BankAccount).filter(models.BankAccount.id == bank_account_id).with_for_update().first()
            if bank:
                bank.balance = round2(bank.balance) + bank_paid

            ft_bank = models.FinancialTransaction(
                account_type="bank",
                bank_account_id=bank_account_id,
                transaction_type="purchase_return",
                amount=bank_paid,
                description=f"Purchase return #{db_ret.id} bank transfer received: {notes}".strip(),
                reference_id=db_ret.id,
                reference_type="purchase_return",
                vendor_id=eff_vendor_id,
                customer_id=eff_customer_id
            )
            db.add(ft_bank)

        if remaining_credit != 0:
            if eff_vendor_id:
                vendor = db.query(models.Vendor).filter(models.Vendor.id == eff_vendor_id).with_for_update().first()
                if vendor:
                    vendor.pending_balance = round2(vendor.pending_balance) - remaining_credit
            elif eff_customer_id:
                customer = db.query(models.Customer).filter(models.Customer.id == eff_customer_id).with_for_update().first()
                if customer:
                    customer.pending_balance = round2(customer.pending_balance) + remaining_credit

            ft_credit = models.FinancialTransaction(
                account_type="customer_credit" if eff_customer_id else "vendor_credit",
                transaction_type="purchase_return",
                amount=remaining_credit,
                description=f"Purchase return #{db_ret.id} vendor credit: {notes}".strip(),
                reference_id=db_ret.id,
                reference_type="purchase_return",
                vendor_id=eff_vendor_id,
                customer_id=eff_customer_id
            )
            db.add(ft_credit)

        db.commit()
        db.refresh(db_ret)
        return {
            "id": db_ret.id,
            "success": True,
            "totalAmount": float(new_amt),
            "cashPaid": float(db_ret.cash_paid or 0),
            "bankPaid": float(db_ret.bank_paid or 0),
            "refundMethod": db_ret.refund_method
        }
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Failed to update purchase return: {str(e)}")

@router.delete("/purchase-returns/{return_id}", dependencies=[Depends(require_admin)])
def delete_purchase_return(return_id: int, db: Session = Depends(get_db)):
    from backend.api.people import calculate_actual_customer_balance, calculate_actual_vendor_balance
    try:
        db_ret = db.query(models.PurchaseReturn).filter(models.PurchaseReturn.id == return_id).with_for_update().first()
        if not db_ret:
            raise HTTPException(status_code=404, detail="Purchase return not found")

        affected_vendor_id = db_ret.vendor_id
        affected_customer_id = db_ret.customer_id

        amt = round2(db_ret.total_amount)
        cash_paid = round2(getattr(db_ret, "cash_paid", 0) or 0)
        bank_paid = round2(getattr(db_ret, "bank_paid", 0) or 0)
        refund_method = getattr(db_ret, "refund_method", "credit") or "credit"

        if cash_paid == 0 and bank_paid == 0:
            if refund_method == "cash":
                cash_paid = amt
            elif refund_method == "bank":
                bank_paid = amt

        for it in sorted(db_ret.items, key=lambda x: x.item_id):
            if getattr(it, "is_damaged", False):
                continue
            db_item = db.query(models.Item).filter(models.Item.id == it.item_id).with_for_update().first()
            if db_item:
                record_inventory_movement(
                    db, db_item, round2(it.quantity),
                    movement_type="PURCHASE_RETURN_CANCEL",
                    reference_type="purchase_return",
                    reference_id=return_id,
                    notes=f"Restore stock on Purchase Return #{return_id} delete",
                )

        if cash_paid > 0:
            cash = db.query(models.CashBalance).with_for_update().first()
            if cash:
                cash.balance = round2(cash.balance) - cash_paid
        if bank_paid > 0 and db_ret.bank_account_id:
            bank = db.query(models.BankAccount).filter(models.BankAccount.id == db_ret.bank_account_id).with_for_update().first()
            if bank:
                bank.balance = round2(bank.balance) - bank_paid

        db.query(models.FinancialTransaction).filter(
            models.FinancialTransaction.reference_id == return_id,
            models.FinancialTransaction.reference_type == "purchase_return"
        ).delete()

        db.query(models.PurchaseReturnItem).filter(models.PurchaseReturnItem.return_id == return_id).delete()
        db.delete(db_ret)
        db.flush()

        if affected_vendor_id:
            vend = db.query(models.Vendor).filter(models.Vendor.id == affected_vendor_id).with_for_update().first()
            if vend:
                vend.pending_balance = calculate_actual_vendor_balance(vend.id, db)
        if affected_customer_id:
            cust = db.query(models.Customer).filter(models.Customer.id == affected_customer_id).with_for_update().first()
            if cust:
                cust.pending_balance = calculate_actual_customer_balance(cust.id, db)

        db.commit()
        return {"success": True, "message": f"Purchase return #{return_id} deleted and related data cleared"}
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Failed to delete purchase return: {str(e)}")

