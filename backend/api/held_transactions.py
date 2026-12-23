from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from decimal import Decimal, ROUND_HALF_UP
from typing import List, Optional, Dict, Any
from datetime import datetime, date
import json

from backend.database import get_db
from backend import models

router = APIRouter(tags=["Draft / Held Transactions"])

def round2(value):
    if value is None:
        return Decimal('0.00')
    return Decimal(str(value)).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)

def _compute_cart_total(cart_data: Any) -> Decimal:
    try:
        items = json.loads(cart_data) if isinstance(cart_data, str) else cart_data
        if not isinstance(items, list):
            return Decimal('0.00')
        total = Decimal('0.00')
        for item in items:
            if not isinstance(item, dict):
                continue
            if item.get("total") is not None:
                total += round2(item.get("total"))
            else:
                qty = Decimal(str(item.get("quantity") or 0))
                price = Decimal(str(item.get("price") or item.get("unitPrice") or item.get("unit_price") or 0))
                total += round2(qty * price)
        return round2(total)
    except Exception:
        return Decimal('0.00')

# ==========================================
# 1. Held Sales
# ==========================================

@router.get("/held-sales")
def get_held_sales(db: Session = Depends(get_db)):
    held = db.query(models.HeldSale).order_by(models.HeldSale.id.desc()).all()
    result = []
    for h in held:
        cust = None
        if h.customer_id:
            c = db.query(models.Customer).filter(models.Customer.id == h.customer_id).first()
            if c:
                cust = {"id": c.id, "name": c.name, "phone": c.phone}
        vend = None
        if h.vendor_id:
            v = db.query(models.Vendor).filter(models.Vendor.id == h.vendor_id).first()
            if v:
                vend = {"id": v.id, "name": v.name, "contact": v.contact}

        effective_total = float(h.total_amount) if h.total_amount and float(h.total_amount) > 0 else float(_compute_cart_total(h.cart_data))

        result.append({
            "id": h.id,
            "customerId": h.customer_id,
            "customer_id": h.customer_id,
            "vendorId": h.vendor_id,
            "vendor_id": h.vendor_id,
            "bankAccountId": h.bank_account_id,
            "bank_account_id": h.bank_account_id,
            "paymentMethod": h.payment_method,
            "payment_method": h.payment_method,
            "cashPaid": float(h.cash_paid),
            "cash_paid": float(h.cash_paid),
            "bankPaid": float(h.bank_paid),
            "bank_paid": float(h.bank_paid),
            "isReturnMode": bool(h.is_return_mode),
            "is_return_mode": bool(h.is_return_mode),
            "returnNotes": h.return_notes or "",
            "return_notes": h.return_notes or "",
            "cartData": h.cart_data,
            "cart_data": h.cart_data,
            "totalAmount": effective_total,
            "total_amount": effective_total,
            "discount": float(h.discount or 0),
            "createdAt": h.created_at.isoformat() if h.created_at else None,
            "created_at": h.created_at.isoformat() if h.created_at else None,
            "customer": cust,
            "vendor": vend
        })
    return result

@router.post("/held-sales", status_code=status.HTTP_201_CREATED)
def create_held_sale(data: Dict[str, Any], db: Session = Depends(get_db)):
    cart_data = data.get("cartData") or data.get("cart_data")
    if not cart_data:
        cart_items = data.get("cartItems") or data.get("cart_items")
        if cart_items:
            cart_data = json.dumps(cart_items)
        else:
            cart_data = "[]"
    elif isinstance(cart_data, (list, dict)):
        cart_data = json.dumps(cart_data)

    raw_total = data.get("totalAmount") if data.get("totalAmount") is not None else data.get("total_amount")
    computed_total = round2(raw_total) if raw_total is not None and Decimal(str(raw_total)) > 0 else _compute_cart_total(cart_data)

    held = models.HeldSale(
        customer_id=data.get("customerId") or data.get("customer_id"),
        vendor_id=data.get("vendorId") or data.get("vendor_id"),
        bank_account_id=data.get("bankAccountId") or data.get("bank_account_id"),
        payment_method=data.get("paymentMethod") or data.get("payment_method") or "cash",
        cash_paid=round2(data.get("cashPaid") or data.get("cash_paid") or 0),
        bank_paid=round2(data.get("bankPaid") or data.get("bank_paid") or 0),
        is_return_mode=bool(data.get("isReturnMode") or data.get("is_return_mode")),
        return_notes=data.get("returnNotes") or data.get("return_notes"),
        cart_data=str(cart_data),
        total_amount=computed_total,
        discount=round2(data.get("discount") or 0)
    )
    db.add(held)
    db.commit()
    db.refresh(held)
    return {"id": held.id, "success": True}

@router.delete("/held-sales/{held_id}")
def delete_held_sale(held_id: int, db: Session = Depends(get_db)):
    held = db.query(models.HeldSale).filter(models.HeldSale.id == held_id).with_for_update().first()
    if not held:
        raise HTTPException(status_code=404, detail="Held bill not found")
    db.delete(held)
    db.commit()
    return {"ok": True, "success": True}

# ==========================================
# 2. Held Purchases
# ==========================================

@router.get("/held-purchases")
def get_held_purchases(db: Session = Depends(get_db)):
    held = db.query(models.HeldPurchase).order_by(models.HeldPurchase.id.desc()).all()
    result = []
    for h in held:
        vend = None
        if h.vendor_id:
            v = db.query(models.Vendor).filter(models.Vendor.id == h.vendor_id).first()
            if v:
                vend = {"id": v.id, "name": v.name, "contact": v.contact}
        cust = None
        if h.customer_id:
            c = db.query(models.Customer).filter(models.Customer.id == h.customer_id).first()
            if c:
                cust = {"id": c.id, "name": c.name, "phone": c.phone}

        result.append({
            "id": h.id,
            "vendorId": h.vendor_id,
            "vendor_id": h.vendor_id,
            "customerId": h.customer_id,
            "customer_id": h.customer_id,
            "bankAccountId": h.bank_account_id,
            "bank_account_id": h.bank_account_id,
            "paymentMethod": h.payment_method,
            "payment_method": h.payment_method,
            "cashPaid": float(h.cash_paid),
            "cash_paid": float(h.cash_paid),
            "bankPaid": float(h.bank_paid),
            "bank_paid": float(h.bank_paid),
            "purchaseDate": h.purchase_date.isoformat() if h.purchase_date else None,
            "purchaseNotes": h.purchase_notes or "",
            "isReturnMode": bool(h.is_return_mode),
            "returnNotes": h.return_notes or "",
            "cartData": h.cart_data,
            "totalAmount": float(h.total_amount),
            "discount": float(h.discount or 0),
            "createdAt": h.created_at.isoformat() if h.created_at else None,
            "vendor": vend,
            "customer": cust
        })
    return result

@router.post("/held-purchases", status_code=status.HTTP_201_CREATED)
def create_held_purchase(data: Dict[str, Any], db: Session = Depends(get_db)):
    cart_data = data.get("cartData") or data.get("cart_data")
    if not cart_data:
        cart_items = data.get("cartItems") or data.get("cart_items")
        if cart_items:
            cart_data = json.dumps(cart_items)
        else:
            cart_data = "[]"
    elif isinstance(cart_data, (list, dict)):
        cart_data = json.dumps(cart_data)

    p_date_str = data.get("purchaseDate") or data.get("purchase_date")
    if p_date_str and isinstance(p_date_str, str) and len(p_date_str) >= 10:
        p_date = datetime.strptime(p_date_str[:10], "%Y-%m-%d").date()
    else:
        p_date = datetime.now().date()

    held = models.HeldPurchase(
        vendor_id=data.get("vendorId") or data.get("vendor_id"),
        customer_id=data.get("customerId") or data.get("customer_id"),
        bank_account_id=data.get("bankAccountId") or data.get("bank_account_id"),
        payment_method=data.get("paymentMethod") or data.get("payment_method") or "cash",
        cash_paid=round2(data.get("cashPaid") or data.get("cash_paid") or 0),
        bank_paid=round2(data.get("bankPaid") or data.get("bank_paid") or 0),
        purchase_date=p_date,
        purchase_notes=data.get("purchaseNotes") or data.get("purchase_notes") or "",
        is_return_mode=bool(data.get("isReturnMode") or data.get("is_return_mode")),
        return_notes=data.get("returnNotes") or data.get("return_notes") or "",
        cart_data=str(cart_data),
        total_amount=round2(data.get("totalAmount") or data.get("total_amount") or 0),
        discount=round2(data.get("discount") or 0)
    )
    db.add(held)
    db.commit()
    db.refresh(held)
    return {"id": held.id, "success": True}

@router.delete("/held-purchases/{held_id}")
def delete_held_purchase(held_id: int, db: Session = Depends(get_db)):
    held = db.query(models.HeldPurchase).filter(models.HeldPurchase.id == held_id).first()
    if not held:
        raise HTTPException(status_code=404, detail="Held purchase not found")
    db.delete(held)
    db.commit()
    return {"ok": True, "success": True}
