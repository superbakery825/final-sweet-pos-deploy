from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session, joinedload
from sqlalchemy import func, or_, and_
from decimal import Decimal, ROUND_HALF_UP
from typing import List, Optional, Dict, Any
from datetime import datetime, date, timedelta
from collections import defaultdict

from backend.database import get_db
from backend import models

router = APIRouter(tags=["Notifications, Orders & Reports"])

def round2(value):
    if value is None:
        return Decimal('0.00')
    return Decimal(str(value)).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)

# ==========================================
# 1. Notifications: Expiry, Reorders & Reminders
from backend.api.auth import get_current_user

# ==========================================
# 1. Notifications: Expiry, Reorders & Reminders
# ==========================================

@router.get("/notifications/reorder-alerts")
def get_reorder_alerts(db: Session = Depends(get_db)):
    from sqlalchemy.orm import joinedload
    items = db.query(models.Item).options(joinedload(models.Item.category)).filter(
        models.Item.is_active == True,
        or_(
            and_(
                models.Item.reorder_level.isnot(None),
                models.Item.reorder_level > 0,
                models.Item.stock <= models.Item.reorder_level
            ),
            models.Item.stock < 0
        )
    ).order_by(models.Item.stock.asc()).all()
    result = []
    for it in items:
        cat_name = it.category_name or (it.category.name if it.category else None) or "Uncategorized"
        result.append({
            "id": it.id,
            "name": it.name,
            "nameUrdu": it.name_urdu,
            "name_urdu": it.name_urdu,
            "stock": float(it.stock),
            "reorderLevel": float(it.reorder_level or 0),
            "reorder_level": float(it.reorder_level or 0),
            "category": cat_name,
            "primaryUnit": it.primary_unit or "unit",
            "primary_unit": it.primary_unit or "unit",
            "secondaryUnit": it.secondary_unit or "piece",
            "secondary_unit": it.secondary_unit or "piece",
            "unitsInPrimary": it.units_in_primary or 1,
            "units_in_primary": it.units_in_primary or 1
        })
    return result

@router.get("/notifications/expiry-alerts")
def get_expiry_alerts(db: Session = Depends(get_db)):
    # Items with expiry dates within next 30 days or already expired
    cutoff_date = datetime.now().date() + timedelta(days=30)
    today = datetime.now().date()

    # 1. Check items table
    items = db.query(models.Item).filter(
        models.Item.is_active == True,
        models.Item.expiry_date.isnot(None),
        models.Item.expiry_date <= cutoff_date
    ).order_by(models.Item.expiry_date.asc()).all()

    seen_item_ids = set()
    result = []

    for it in items:
        seen_item_ids.add(it.id)
        days_left = (it.expiry_date - today).days
        result.append({
            "id": it.id,
            "itemId": it.id,
            "item_id": it.id,
            "name": it.name,
            "itemName": it.name,
            "item_name": it.name,
            "nameUrdu": it.name_urdu,
            "name_urdu": it.name_urdu,
            "stock": float(it.stock),
            "quantity": float(it.stock),
            "expiryDate": it.expiry_date.isoformat(),
            "expiry_date": it.expiry_date.isoformat(),
            "primaryUnit": it.primary_unit or "unit",
            "primary_unit": it.primary_unit or "unit",
            "secondaryUnit": it.secondary_unit or "piece",
            "secondary_unit": it.secondary_unit or "piece",
            "daysLeft": days_left,
            "days_left": days_left,
            "isExpired": days_left < 0,
            "is_expired": days_left < 0
        })

    # 2. Check PurchaseItem for any other batches of items not yet included
    from sqlalchemy.orm import joinedload
    p_items = (
        db.query(models.PurchaseItem)
        .options(joinedload(models.PurchaseItem.item))
        .join(models.Item, models.PurchaseItem.item_id == models.Item.id)
        .filter(
            models.Item.is_active == True,
            models.PurchaseItem.expiry_date.isnot(None),
            models.PurchaseItem.expiry_date <= cutoff_date
        )
        .order_by(models.PurchaseItem.expiry_date.asc())
        .all()
    )

    for pi in p_items:
        it = pi.item
        if it and it.id not in seen_item_ids:
            seen_item_ids.add(it.id)
            days_left = (pi.expiry_date - today).days
            result.append({
                "id": pi.id,
                "itemId": it.id,
                "item_id": it.id,
                "name": it.name,
                "itemName": it.name,
                "item_name": it.name,
                "nameUrdu": it.name_urdu,
                "name_urdu": it.name_urdu,
                "stock": float(it.stock),
                "quantity": float(pi.quantity),
                "expiryDate": pi.expiry_date.isoformat(),
                "expiry_date": pi.expiry_date.isoformat(),
                "primaryUnit": it.primary_unit or "unit",
                "primary_unit": it.primary_unit or "unit",
                "secondaryUnit": it.secondary_unit or "piece",
                "secondary_unit": it.secondary_unit or "piece",
                "daysLeft": days_left,
                "days_left": days_left,
                "isExpired": days_left < 0,
                "is_expired": days_left < 0
            })

    return result

@router.get("/notifications/customer-balance-reminders")
def get_customer_balance_reminders(db: Session = Depends(get_db)):
    """
    Retrieve automatic customer pending balance reminders.
    Condition: Customer pending_balance > 0 AND at least 7 complete days have elapsed
    since the customer's last qualifying sales transaction.
    """
    now = datetime.now()
    seven_days_ago = now - timedelta(days=7)

    sales_subq = (
        db.query(
            models.Sale.customer_id.label("cust_id"),
            func.max(models.Sale.date).label("latest_sale_date")
        )
        .filter(models.Sale.customer_id.isnot(None))
        .group_by(models.Sale.customer_id)
        .subquery()
    )

    eligible = (
        db.query(models.Customer, sales_subq.c.latest_sale_date)
        .join(sales_subq, models.Customer.id == sales_subq.c.cust_id)
        .filter(
            models.Customer.is_active == True,
            models.Customer.pending_balance > 0,
            sales_subq.c.latest_sale_date <= seven_days_ago
        )
        .order_by(sales_subq.c.latest_sale_date.asc())
        .all()
    )

    result = []
    for cust, latest_date in eligible:
        bal = float(cust.pending_balance or 0)
        days_since = (now.date() - latest_date.date()).days
        last_visit_formatted = latest_date.strftime("%d %B %Y")

        result.append({
            "id": f"cust-bal-{cust.id}",
            "customerId": cust.id,
            "customer_id": cust.id,
            "customerName": cust.name,
            "customer_name": cust.name,
            "customerPhone": cust.phone or "",
            "customer_phone": cust.phone or "",
            "pendingBalance": bal,
            "pending_balance": bal,
            "lastVisit": latest_date.isoformat(),
            "last_visit": latest_date.isoformat(),
            "lastVisitFormatted": last_visit_formatted,
            "last_visit_formatted": last_visit_formatted,
            "daysSinceLastVisit": days_since,
            "days_since_last_visit": days_since,
            "title": f"Pending Payment Reminder",
            "message": f"{cust.name} has an outstanding balance of Rs. {bal:,.2f}. Last visit was {days_since} days ago ({last_visit_formatted})."
        })

    return result

@router.get("/notifications/reminders")
def get_reminders(db: Session = Depends(get_db)):
    reminders = db.query(models.Reminder).order_by(models.Reminder.remind_at.asc()).all()
    result = []
    for r in reminders:
        result.append({
            "id": r.id,
            "title": r.title,
            "description": r.description or "",
            "remindAt": r.remind_at.isoformat() if r.remind_at else None,
            "remind_at": r.remind_at.isoformat() if r.remind_at else None,
            "priority": r.priority,
            "isCompleted": bool(r.is_completed),
            "is_completed": bool(r.is_completed),
            "createdByName": r.created_by_name or "System",
            "created_by_name": r.created_by_name or "System"
        })
    return result

@router.post("/notifications/reminders", status_code=status.HTTP_201_CREATED)
def create_reminder(
    data: Dict[str, Any],
    db: Session = Depends(get_db),
    current_user: Optional[models.AuthUser] = Depends(get_current_user)
):
    title = data.get("title")
    if not title:
        raise HTTPException(status_code=400, detail="Title is required")
        
    remind_at_str = data.get("remindAt") or data.get("remind_at")
    if remind_at_str:
        try:
            remind_at = datetime.fromisoformat(remind_at_str.replace("Z", "+00:00"))
        except Exception:
            remind_at = datetime.now() + timedelta(hours=1)
    else:
        remind_at = datetime.now() + timedelta(hours=1)

    creator_id = current_user.id if current_user and hasattr(current_user, "id") else None
    creator_name = (getattr(current_user, "display_name", None) or getattr(current_user, "username", None)) if current_user and hasattr(current_user, "id") else "System"

    r = models.Reminder(
        title=title.strip(),
        description=data.get("description") or "",
        remind_at=remind_at,
        priority=data.get("priority") or "normal",
        is_completed=False,
        created_by=creator_id,
        created_by_name=creator_name
    )
    db.add(r)
    db.commit()
    db.refresh(r)
    return {"id": r.id, "success": True}

@router.patch("/notifications/reminders/{reminder_id}")
def update_reminder_status(reminder_id: int, data: Dict[str, Any], db: Session = Depends(get_db)):
    r = db.query(models.Reminder).filter(models.Reminder.id == reminder_id).first()
    if not r:
        raise HTTPException(status_code=404, detail="Reminder not found")
        
    if "isCompleted" in data or "is_completed" in data:
        r.is_completed = bool(data.get("isCompleted", data.get("is_completed")))
    if "title" in data:
        r.title = data["title"]
    if "description" in data:
        r.description = data["description"]
    if "priority" in data:
        r.priority = data["priority"]
    if "remindAt" in data or "remind_at" in data:
        remind_at_val = data.get("remindAt") or data.get("remind_at")
        if remind_at_val:
            try:
                r.remind_at = datetime.fromisoformat(remind_at_val.replace("Z", "+00:00"))
            except Exception:
                pass
        
    db.commit()
    db.refresh(r)
    return {
        "id": r.id,
        "isCompleted": r.is_completed,
        "remindAt": r.remind_at.isoformat() if r.remind_at else None
    }

@router.delete("/notifications/reminders/{reminder_id}")
def delete_reminder(reminder_id: int, db: Session = Depends(get_db)):
    r = db.query(models.Reminder).filter(models.Reminder.id == reminder_id).first()
    if not r:
        raise HTTPException(status_code=404, detail="Reminder not found")
    db.delete(r)
    db.commit()
    return {"ok": True, "success": True}

# ==========================================
# 2. Order Sheet
# ==========================================

@router.get("/order-sheet")
def get_order_sheet(
    start_date: Optional[str] = Query(None, alias="startDate"),
    end_date: Optional[str] = Query(None, alias="endDate"),
    db: Session = Depends(get_db)
):
    items = db.query(models.Item).filter(models.Item.is_active == True).all()
    
    # Calculate sold quantities in date range from sale_items
    sales_query = db.query(
        models.SaleItem.item_id,
        func.sum(models.SaleItem.quantity).label("sold_qty")
    ).join(models.Sale, models.SaleItem.sale_id == models.Sale.id)
    
    if start_date:
        sales_query = sales_query.filter(models.Sale.date >= start_date)
    if end_date:
        sales_query = sales_query.filter(models.Sale.date <= f"{end_date} 23:59:59")
        
    sales_data = {row.item_id: float(row.sold_qty) for row in sales_query.group_by(models.SaleItem.item_id).all()}
    
    result = []
    for idx, it in enumerate(items, start=1):
        sold = sales_data.get(it.id, 0.0)
        cat_name = it.category_name or (it.category.name if it.category else None) or "Uncategorized"
        manuf_name = it.manufacturer_name or (it.manufacturer.name if it.manufacturer else None) or "Unassigned"
        
        result.append({
            "sr": idx,
            "itemId": it.id,
            "itemName": it.name,
            "nameUrdu": it.name_urdu,
            "name_urdu": it.name_urdu,
            "categoryName": cat_name,
            "category_name": cat_name,
            "manufacturerName": manuf_name,
            "manufacturer_name": manuf_name,
            "soldQuantity": sold,
            "currentStock": float(it.stock),
            "primaryUnit": it.primary_unit or "unit",
            "secondaryUnit": it.secondary_unit or "piece",
            "unitsInPrimary": it.units_in_primary or 1
        })
    return result

# ==========================================
# 2.1 Saved Order Sheets Management (CRUD)
# ==========================================

def serialize_order_sheet(order: models.OrderSheet) -> Dict[str, Any]:
    return {
        "id": order.id,
        "orderNumber": order.order_number or f"ORD-{order.id:04d}",
        "order_number": order.order_number or f"ORD-{order.id:04d}",
        "startDate": order.start_date,
        "start_date": order.start_date,
        "endDate": order.end_date,
        "end_date": order.end_date,
        "notes": order.notes or "",
        "totalItems": order.total_items,
        "total_items": order.total_items,
        "totalQuantity": float(order.total_quantity or 0),
        "total_quantity": float(order.total_quantity or 0),
        "createdAt": order.created_at.isoformat() if order.created_at else None,
        "created_at": order.created_at.isoformat() if order.created_at else None,
        "updatedAt": order.updated_at.isoformat() if order.updated_at else None,
        "updated_at": order.updated_at.isoformat() if order.updated_at else None,
        "items": [
            {
                "id": it.id,
                "itemId": it.item_id,
                "item_id": it.item_id,
                "itemName": it.item_name,
                "item_name": it.item_name,
                "itemNameUrdu": it.item_name_urdu or "",
                "name_urdu": it.item_name_urdu or "",
                "manufacturerName": it.manufacturer_name or "",
                "manufacturer_name": it.manufacturer_name or "",
                "categoryName": it.category_name or "",
                "category_name": it.category_name or "",
                "requiredQty": float(it.required_qty or 0),
                "required_qty": float(it.required_qty or 0),
                "primaryUnit": it.primary_unit or "unit",
                "primary_unit": it.primary_unit or "unit",
            }
            for it in (order.items or [])
        ]
    }

@router.get("/order-sheets")
def get_order_sheets(db: Session = Depends(get_db)):
    orders = db.query(models.OrderSheet).options(
        joinedload(models.OrderSheet.items)
    ).order_by(models.OrderSheet.created_at.desc(), models.OrderSheet.id.desc()).all()
    return [serialize_order_sheet(order) for order in orders]

@router.get("/order-sheets/{order_id}")
def get_order_sheet_by_id(order_id: int, db: Session = Depends(get_db)):
    order = db.query(models.OrderSheet).options(
        joinedload(models.OrderSheet.items)
    ).filter(models.OrderSheet.id == order_id).first()
    if not order:
        raise HTTPException(status_code=404, detail="Order Sheet not found")
    return serialize_order_sheet(order)

@router.post("/order-sheets", status_code=201)
def create_saved_order_sheet(data: Dict[str, Any], db: Session = Depends(get_db)):
    items_data = data.get("items") or []
    if not items_data:
        raise HTTPException(status_code=400, detail="Cannot save order sheet with no items")

    from sqlalchemy import text as _sa_text
    next_id = db.execute(_sa_text("SELECT nextval('order_sheet_seq')")).scalar()
    order_num = data.get("orderNumber") or data.get("order_number") or f"ORD-{int(next_id):04d}"

    total_qty = Decimal('0')
    unique_items_map = {}
    for it in items_data:
        iid = int(it.get("itemId") or it.get("item_id") or 0)
        if iid <= 0:
            continue
        rqty = round2(it.get("requiredQty") or it.get("required_qty") or 0)
        if rqty <= 0:
            continue
        total_qty += rqty
        if iid in unique_items_map:
            unique_items_map[iid]["required_qty"] += rqty
        else:
            unique_items_map[iid] = {
                "item_id": iid,
                "item_name": it.get("itemName") or it.get("item_name") or f"Item #{iid}",
                "item_name_urdu": it.get("itemNameUrdu") or it.get("name_urdu") or it.get("item_name_urdu"),
                "manufacturer_name": it.get("manufacturerName") or it.get("manufacturer_name") or "",
                "category_name": it.get("categoryName") or it.get("category_name") or "",
                "required_qty": rqty,
                "primary_unit": it.get("primaryUnit") or it.get("primary_unit") or "unit",
            }

    if not unique_items_map:
        raise HTTPException(status_code=400, detail="At least one item must have a required quantity greater than 0")

    order = models.OrderSheet(
        order_number=order_num,
        start_date=data.get("startDate") or data.get("start_date"),
        end_date=data.get("endDate") or data.get("end_date"),
        notes=data.get("notes") or "",
        total_items=len(unique_items_map),
        total_quantity=total_qty,
        created_at=datetime.now(),
        updated_at=datetime.now()
    )
    db.add(order)
    db.flush()

    for item_vals in unique_items_map.values():
        db_item = models.OrderSheetItem(
            order_sheet_id=order.id,
            **item_vals
        )
        db.add(db_item)

    db.commit()
    db.refresh(order)
    return serialize_order_sheet(order)

@router.put("/order-sheets/{order_id}")
def update_saved_order_sheet(order_id: int, data: Dict[str, Any], db: Session = Depends(get_db)):
    order = db.query(models.OrderSheet).filter(models.OrderSheet.id == order_id).with_for_update().first()
    if not order:
        raise HTTPException(status_code=404, detail="Order Sheet not found")

    items_data = data.get("items") or []
    if not items_data:
        raise HTTPException(status_code=400, detail="Cannot save order sheet with no items")

    total_qty = Decimal('0')
    unique_items_map = {}
    for it in items_data:
        iid = int(it.get("itemId") or it.get("item_id") or 0)
        if iid <= 0:
            continue
        rqty = round2(it.get("requiredQty") or it.get("required_qty") or 0)
        if rqty <= 0:
            continue
        total_qty += rqty
        if iid in unique_items_map:
            unique_items_map[iid]["required_qty"] += rqty
        else:
            unique_items_map[iid] = {
                "item_id": iid,
                "item_name": it.get("itemName") or it.get("item_name") or f"Item #{iid}",
                "item_name_urdu": it.get("itemNameUrdu") or it.get("name_urdu") or it.get("item_name_urdu"),
                "manufacturer_name": it.get("manufacturerName") or it.get("manufacturer_name") or "",
                "category_name": it.get("categoryName") or it.get("category_name") or "",
                "required_qty": rqty,
                "primary_unit": it.get("primaryUnit") or it.get("primary_unit") or "unit",
            }

    if not unique_items_map:
        raise HTTPException(status_code=400, detail="At least one item must have a required quantity greater than 0")

    order.start_date = data.get("startDate") or data.get("start_date") or order.start_date
    order.end_date = data.get("endDate") or data.get("end_date") or order.end_date
    if "notes" in data:
        order.notes = data.get("notes") or ""
    order.total_items = len(unique_items_map)
    order.total_quantity = total_qty
    order.updated_at = datetime.now()

    db.query(models.OrderSheetItem).filter(models.OrderSheetItem.order_sheet_id == order_id).delete()
    for item_vals in unique_items_map.values():
        db_item = models.OrderSheetItem(
            order_sheet_id=order.id,
            **item_vals
        )
        db.add(db_item)

    db.commit()
    db.refresh(order)
    return serialize_order_sheet(order)

@router.delete("/order-sheets/{order_id}")
def delete_saved_order_sheet(order_id: int, db: Session = Depends(get_db)):
    order = db.query(models.OrderSheet).filter(models.OrderSheet.id == order_id).first()
    if not order:
        raise HTTPException(status_code=404, detail="Order Sheet not found")

    db.delete(order)
    db.commit()
    return {"ok": True, "message": f"Order #{order_id} deleted successfully"}

# ==========================================
# 3. Reports & Profit Analytics
# ==========================================

@router.get("/reports/profit-summary")
def get_profit_summary(
    start_date: Optional[str] = Query(None, alias="startDate"),
    end_date: Optional[str] = Query(None, alias="endDate"),
    db: Session = Depends(get_db)
):
    from sqlalchemy import func as sa_func
    sales_q = db.query(
        sa_func.count(models.Sale.id),
        sa_func.coalesce(sa_func.sum(models.Sale.total_amount - sa_func.coalesce(models.Sale.discount, 0)), 0),
    )
    if start_date:
        sales_q = sales_q.filter(models.Sale.date >= start_date)
    if end_date:
        sales_q = sales_q.filter(models.Sale.date <= f"{end_date} 23:59:59")
    invoice_count, gross_rev = sales_q.one()

    cost_q = db.query(
        sa_func.coalesce(sa_func.sum(models.SaleItem.quantity * sa_func.coalesce(models.SaleItem.cost, 0)), 0)
    ).join(models.Sale, models.SaleItem.sale_id == models.Sale.id)
    if start_date:
        cost_q = cost_q.filter(models.Sale.date >= start_date)
    if end_date:
        cost_q = cost_q.filter(models.Sale.date <= f"{end_date} 23:59:59")
    gross_cost = cost_q.scalar() or Decimal("0.00")

    # Deduct sale returns from net revenue and undamaged returned stock from COGS (FIN-08)
    ret_q = db.query(sa_func.coalesce(sa_func.sum(models.SaleReturn.total_amount), 0))
    if start_date:
        ret_q = ret_q.filter(models.SaleReturn.date >= start_date)
    if end_date:
        ret_q = ret_q.filter(models.SaleReturn.date <= f"{end_date} 23:59:59")
    ret_rev = ret_q.scalar() or Decimal("0.00")

    ret_cost_q = (
        db.query(sa_func.coalesce(sa_func.sum(models.SaleReturnItem.quantity * sa_func.coalesce(models.Item.cost_price, 0)), 0))
        .join(models.SaleReturn, models.SaleReturnItem.return_id == models.SaleReturn.id)
        .join(models.Item, models.SaleReturnItem.item_id == models.Item.id)
        .filter(models.SaleReturnItem.is_damaged == False)
    )
    if start_date:
        ret_cost_q = ret_cost_q.filter(models.SaleReturn.date >= start_date)
    if end_date:
        ret_cost_q = ret_cost_q.filter(models.SaleReturn.date <= f"{end_date} 23:59:59")
    ret_cost = ret_cost_q.scalar() or Decimal("0.00")

    total_rev_dec = round2(gross_rev) - round2(ret_rev)
    total_cost_dec = max(Decimal("0.00"), round2(gross_cost) - round2(ret_cost))
    total_profit_dec = total_rev_dec - total_cost_dec
    total_revenue = float(total_rev_dec)
    total_cost = float(total_cost_dec)
    total_profit = float(total_profit_dec)
    return {
        "invoiceCount": invoice_count,
        "totalRevenue": total_revenue,
        "totalCost": total_cost,
        "totalProfit": total_profit
    }

@router.get("/reports/profit-invoices")
def get_profit_invoices(
    start_date: Optional[str] = Query(None, alias="startDate"),
    end_date: Optional[str] = Query(None, alias="endDate"),
    db: Session = Depends(get_db)
):
    sales_query = db.query(models.Sale)
    if start_date:
        sales_query = sales_query.filter(models.Sale.date >= start_date)
    if end_date:
        sales_query = sales_query.filter(models.Sale.date <= f"{end_date} 23:59:59")
        
    sales = sales_query.order_by(models.Sale.id.desc()).all()
    result = []
    for s in sales:
        rev_dec = round2(s.total_amount) - round2(s.discount or 0)
        cost_dec = sum(round2(it.quantity) * round2(it.cost or 0) for it in s.items)
        profit_dec = rev_dec - cost_dec
        rev = float(rev_dec)
        cost = float(cost_dec)
        profit = float(profit_dec)
        margin = (profit / rev * 100) if rev > 0 else 0.0
        
        party_name = s.customer.name if s.customer else (s.vendor.name if s.vendor else "Walk-in")
        party_type = "Customer" if s.customer else ("Vendor" if s.vendor else "Walk-in")
        
        result.append({
            "invoiceNumber": f"INV-{s.id}",
            "invoiceId": s.id,
            "saleId": s.id,
            "date": s.date.strftime("%Y-%m-%d %H:%M") if s.date else "",
            "partyName": party_name,
            "partyType": party_type,
            "totalRevenue": rev,
            "revenue": rev,
            "totalCost": cost,
            "cost": cost,
            "grossProfit": profit,
            "profit": profit,
            "profitMargin": round(margin, 2)
        })
    return result

@router.get("/reports/customer-profit-summary")
def get_customer_profit_summary(
    customer_id: Optional[int] = Query(None, alias="customerId"),
    start_date: Optional[str] = Query(None, alias="startDate"),
    end_date: Optional[str] = Query(None, alias="endDate"),
    db: Session = Depends(get_db)
):
    start_str = start_date if isinstance(start_date, str) and start_date.strip() else None
    end_str = end_date if isinstance(end_date, str) and end_date.strip() else None

    cust_info = None
    if customer_id and not isinstance(customer_id, type(Query)):
        cust = db.query(models.Customer).filter(models.Customer.id == int(customer_id)).first()
        if not cust:
            raise HTTPException(status_code=404, detail="Customer not found")
        cust_info = {
            "id": cust.id,
            "name": cust.name,
            "phone": cust.phone,
            "address": cust.address,
            "pendingBalance": float(cust.pending_balance or 0)
        }

    sales_query = db.query(models.Sale).options(
        joinedload(models.Sale.items).joinedload(models.SaleItem.item),
        joinedload(models.Sale.customer)
    )
    if cust_info:
        sales_query = sales_query.filter(models.Sale.customer_id == cust_info["id"])
    if start_str:
        sales_query = sales_query.filter(models.Sale.date >= start_str)
    if end_str:
        sales_query = sales_query.filter(models.Sale.date <= f"{end_str} 23:59:59")

    sales = sales_query.order_by(models.Sale.date.desc(), models.Sale.id.desc()).all()

    returns_query = db.query(models.SaleReturn).options(
        joinedload(models.SaleReturn.items).joinedload(models.SaleReturnItem.item),
        joinedload(models.SaleReturn.customer)
    )
    if cust_info:
        returns_query = returns_query.filter(models.SaleReturn.customer_id == cust_info["id"])
    if start_str:
        returns_query = returns_query.filter(models.SaleReturn.date >= start_str)
    if end_str:
        returns_query = returns_query.filter(models.SaleReturn.date <= f"{end_str} 23:59:59")

    returns = returns_query.order_by(models.SaleReturn.date.desc(), models.SaleReturn.id.desc()).all()

    gross_sales_dec = Decimal('0.00')
    total_discount_dec = Decimal('0.00')
    total_cogs_dec = Decimal('0.00')
    invoices_list = []
    product_stats = {}

    for s in sales:
        s_discount = round2(s.discount or 0)
        total_discount_dec += s_discount

        s_items_gross = Decimal('0.00')
        s_items_cost = Decimal('0.00')
        items_data = []

        for si in s.items:
            qty = round2(si.quantity or 0)
            rate = round2(si.rate or 0)
            cost = round2(si.cost or (si.item.cost_price if si.item else 0) or 0)
            line_total = round2(si.total or (qty * rate))
            line_cost = round2(qty * cost)

            s_items_gross += line_total
            s_items_cost += line_cost

            p_id = si.item_id
            if p_id not in product_stats:
                product_stats[p_id] = {
                    "itemId": p_id,
                    "itemName": si.item.name if si.item else f"Item #{p_id}",
                    "quantity": Decimal('0.00'),
                    "gross": Decimal('0.00'),
                    "cost": Decimal('0.00'),
                }
            product_stats[p_id]["quantity"] += qty
            product_stats[p_id]["gross"] += line_total
            product_stats[p_id]["cost"] += line_cost

            items_data.append({
                "itemId": si.item_id,
                "itemName": si.item.name if si.item else f"Item #{si.item_id}",
                "quantity": float(qty),
                "rate": float(rate),
                "cost": float(cost),
                "total": float(line_total),
            })

        if s_items_gross == 0 and s.total_amount:
            s_items_gross = round2(s.total_amount)

        gross_sales_dec += s_items_gross
        total_cogs_dec += s_items_cost

        inv_net = s_items_gross - s_discount
        inv_profit = inv_net - s_items_cost
        inv_margin = (float(inv_profit) / float(inv_net) * 100) if inv_net > 0 else 0.0

        invoices_list.append({
            "invoiceId": s.id,
            "receiptNumber": s.id,
            "date": s.date.strftime("%Y-%m-%d %H:%M") if s.date else "",
            "customerName": s.customer.name if s.customer else "Walk-in Customer",
            "grossAmount": float(s_items_gross),
            "discount": float(s_discount),
            "netAmount": float(inv_net),
            "cost": float(s_items_cost),
            "profit": float(inv_profit),
            "margin": round(inv_margin, 2),
            "items": items_data,
        })

    return_gross_dec = Decimal('0.00')
    return_cogs_dec = Decimal('0.00')
    returns_list = []

    for r in returns:
        r_items_gross = Decimal('0.00')
        r_items_cost = Decimal('0.00')
        r_items_data = []

        for ri in r.items:
            qty = round2(ri.quantity or 0)
            rate = round2(ri.rate or 0)
            cost = round2(ri.item.cost_price if ri.item and ri.item.cost_price else 0)
            line_total = round2(ri.total or (qty * rate))
            line_cost = round2(qty * cost)

            r_items_gross += line_total
            r_items_cost += line_cost

            p_id = ri.item_id
            if p_id in product_stats:
                product_stats[p_id]["quantity"] -= qty
                product_stats[p_id]["gross"] -= line_total
                product_stats[p_id]["cost"] -= line_cost

            r_items_data.append({
                "itemId": ri.item_id,
                "itemName": ri.item.name if ri.item else f"Item #{ri.item_id}",
                "quantity": float(qty),
                "rate": float(rate),
                "cost": float(cost),
                "total": float(line_total),
            })

        if r_items_gross == 0 and r.total_amount:
            r_items_gross = round2(r.total_amount)

        return_gross_dec += r_items_gross
        return_cogs_dec += r_items_cost

        returns_list.append({
            "returnId": r.id,
            "saleId": r.sale_id,
            "date": r.date.strftime("%Y-%m-%d %H:%M") if r.date else "",
            "customerName": r.customer.name if r.customer else "",
            "refundMethod": getattr(r, "refund_method", "credit") or "credit",
            "grossAmount": float(r_items_gross),
            "cost": float(r_items_cost),
            "items": r_items_data,
            "notes": r.notes,
        })

    final_gross_sales = gross_sales_dec - return_gross_dec
    final_cogs = total_cogs_dec - return_cogs_dec
    final_net_sales = final_gross_sales - total_discount_dec
    final_gross_profit = final_gross_sales - final_cogs
    final_net_profit = final_net_sales - final_cogs
    final_margin = (float(final_net_profit) / float(final_net_sales) * 100) if final_net_sales > 0 else 0.0

    top_products = [
        {
            "itemId": p["itemId"],
            "itemName": p["itemName"],
            "quantity": float(p["quantity"]),
            "gross": float(p["gross"]),
            "cost": float(p["cost"]),
            "profit": float(p["gross"] - p["cost"]),
            "margin": round((float(p["gross"] - p["cost"]) / float(p["gross"]) * 100) if p["gross"] > 0 else 0.0, 2)
        }
        for p in product_stats.values() if p["quantity"] > 0 or p["gross"] > 0
    ]
    top_products.sort(key=lambda x: x["profit"], reverse=True)

    return {
        "customer": cust_info,
        "period": {
            "startDate": start_date,
            "endDate": end_date
        },
        "summary": {
            "grossSales": float(final_gross_sales),
            "totalDiscount": float(total_discount_dec),
            "netSales": float(final_net_sales),
            "totalCost": float(final_cogs),
            "grossProfit": float(final_gross_profit),
            "otherDeductions": float(return_gross_dec),
            "netProfit": float(final_net_profit),
            "profitMargin": round(final_margin, 2),
            "invoiceCount": len(invoices_list),
            "returnCount": len(returns_list),
            "rawGrossSales": float(gross_sales_dec),
            "returnGrossDeduction": float(return_gross_dec),
            "returnCostDeduction": float(return_cogs_dec),
        },
        "invoices": invoices_list,
        "returns": returns_list,
        "topProducts": top_products
    }

@router.get("/reports/sale-invoice-items")
def get_sale_invoice_items(
    start_date: Optional[str] = Query(None, alias="startDate"),
    end_date: Optional[str] = Query(None, alias="endDate"),
    db: Session = Depends(get_db)
):
    from sqlalchemy.orm import joinedload
    query = (
        db.query(models.SaleItem)
        .options(
            joinedload(models.SaleItem.sale).joinedload(models.Sale.customer),
            joinedload(models.SaleItem.sale).joinedload(models.Sale.vendor),
            joinedload(models.SaleItem.item),
        )
        .join(models.Sale, models.SaleItem.sale_id == models.Sale.id)
    )
    if start_date:
        query = query.filter(models.Sale.date >= start_date)
    if end_date:
        query = query.filter(models.Sale.date <= f"{end_date} 23:59:59")
        
    items = query.order_by(models.Sale.id.desc()).all()
    result = []
    for it in items:
        s = it.sale
        party_name = s.customer.name if s.customer else (s.vendor.name if s.vendor else "Walk-in")
        party_type = "Customer" if s.customer else ("Vendor" if s.vendor else "Walk-in")
        
        line_rev = float(it.total)
        line_cost = float(it.quantity) * float(it.cost or 0)
        profit = line_rev - line_cost
        
        result.append({
            "invoiceNumber": f"INV-{s.id}",
            "invoiceId": s.id,
            "saleId": s.id,
            "date": s.date.strftime("%Y-%m-%d %H:%M") if s.date else "",
            "partyName": party_name,
            "partyType": party_type,
            "itemName": it.item.name if it.item else f"Item #{it.item_id}",
            "itemId": it.item_id,
            "quantity": float(it.quantity),
            "rate": float(it.rate),
            "cost": float(it.cost or 0),
            "total": line_rev,
            "profit": profit
        })
    return result

@router.get("/reports/purchase-invoice-items")
def get_purchase_invoice_items(
    start_date: Optional[str] = Query(None, alias="startDate"),
    end_date: Optional[str] = Query(None, alias="endDate"),
    db: Session = Depends(get_db)
):
    from sqlalchemy.orm import joinedload
    query = (
        db.query(models.PurchaseItem)
        .options(
            joinedload(models.PurchaseItem.purchase).joinedload(models.Purchase.vendor),
            joinedload(models.PurchaseItem.item),
        )
        .join(models.Purchase, models.PurchaseItem.purchase_id == models.Purchase.id)
    )
    if start_date:
        query = query.filter(models.Purchase.date >= start_date)
    if end_date:
        query = query.filter(models.Purchase.date <= f"{end_date} 23:59:59")
        
    items = query.order_by(models.Purchase.id.desc()).all()
    result = []
    for it in items:
        p = it.purchase
        party_name = p.vendor.name if p.vendor else "Vendor"
        
        result.append({
            "invoiceNumber": f"PUR-{p.id}",
            "invoiceId": p.id,
            "purchaseId": p.id,
            "date": p.date.strftime("%Y-%m-%d %H:%M") if p.date else "",
            "partyName": party_name,
            "partyType": "Vendor",
            "itemName": it.item.name if it.item else f"Item #{it.item_id}",
            "itemId": it.item_id,
            "quantity": float(it.quantity),
            "rate": float(it.cost),
            "cost": float(it.cost),
            "total": float(it.total)
        })
    return result

def generate_cashbook_report(biz_date: date, db: Session) -> Dict[str, Any]:
    day_start = datetime.combine(biz_date, datetime.min.time())
    day_end = datetime.combine(biz_date, datetime.max.time())

    # Query transactions of that day
    txs = db.query(models.FinancialTransaction).filter(
        models.FinancialTransaction.date >= day_start,
        models.FinancialTransaction.date <= day_end
    ).all()

    # Inflows
    sales_cash = sum(float(t.amount) for t in txs if t.transaction_type == "sale" and t.account_type == "cash")
    sales_bank = sum(float(t.amount) for t in txs if t.transaction_type == "sale" and t.account_type == "bank")

    receipts_cash = sum(float(t.amount) for t in txs if t.transaction_type == "customer_receipt" and t.account_type == "cash")
    receipts_bank = sum(float(t.amount) for t in txs if t.transaction_type == "customer_receipt" and t.account_type == "bank")

    purchase_returns_cash = sum(float(t.amount) for t in txs if t.transaction_type == "purchase_return" and t.account_type == "cash")
    purchase_returns_bank = sum(float(t.amount) for t in txs if t.transaction_type == "purchase_return" and t.account_type == "bank")

    # In case customer journal has offset account cash/bank
    for t in txs:
        if t.transaction_type == "customer_journal":
            is_credit = "CREDIT:" in (t.notes or "").upper() or "CREDIT" in (t.description or "").upper()
            if is_credit:
                if t.account_type == "cash":
                    receipts_cash += float(t.amount)
                elif t.account_type == "bank":
                    receipts_bank += float(t.amount)

    cash_total_col = round(sales_cash + receipts_cash + purchase_returns_cash, 2)
    bank_total_col = round(sales_bank + receipts_bank + purchase_returns_bank, 2)
    total_collections = round(cash_total_col + bank_total_col, 2)

    collections = {
        "cashSales": round(sales_cash, 2),
        "bankSales": round(sales_bank, 2),
        "cashCustomerReceipts": round(receipts_cash, 2),
        "bankCustomerReceipts": round(receipts_bank, 2),
        "cashPurchaseReturns": round(purchase_returns_cash, 2),
        "bankPurchaseReturns": round(purchase_returns_bank, 2),
        "cashTotal": cash_total_col,
        "bankTotal": bank_total_col,
        "total": total_collections,
    }

    opening_cash = {
        "sales": round(sales_cash, 2),
        "customerReceipts": round(receipts_cash, 2),
        "total": cash_total_col,
    }

    # Outflows
    expenses_cash = sum(float(t.amount) for t in txs if t.transaction_type == "expense" and t.account_type == "cash")
    expenses_bank = sum(float(t.amount) for t in txs if t.transaction_type == "expense" and t.account_type == "bank")

    purchases_cash = sum(float(t.amount) for t in txs if t.transaction_type == "purchase" and t.account_type == "cash")
    purchases_bank = sum(float(t.amount) for t in txs if t.transaction_type == "purchase" and t.account_type == "bank")

    vendor_cash = sum(float(t.amount) for t in txs if t.transaction_type == "vendor_payment" and t.account_type == "cash")
    vendor_bank = sum(float(t.amount) for t in txs if t.transaction_type == "vendor_payment" and t.account_type == "bank")

    # In case vendor journal has offset account cash/bank
    for t in txs:
        if t.transaction_type == "vendor_journal":
            is_debit = "DEBIT:" in (t.notes or "").upper() or "DEBIT" in (t.description or "").upper()
            if is_debit:
                if t.account_type == "cash":
                    vendor_cash += float(t.amount)
                elif t.account_type == "bank":
                    vendor_bank += float(t.amount)

    employee_cash = sum(float(t.amount) for t in txs if t.transaction_type in ["salary", "employee_payment"] and t.account_type == "cash")
    employee_bank = sum(float(t.amount) for t in txs if t.transaction_type in ["salary", "employee_payment"] and t.account_type == "bank")

    sale_returns_cash = sum(float(t.amount) for t in txs if t.transaction_type == "sale_return" and t.account_type == "cash")
    sale_returns_bank = sum(float(t.amount) for t in txs if t.transaction_type == "sale_return" and t.account_type == "bank")

    daily_outflows = {
        "expenses": {
            "total": round(expenses_cash + expenses_bank, 2),
            "cash": round(expenses_cash, 2),
            "bank": round(expenses_bank, 2),
        },
        "vendorPayments": {
            "total": round(purchases_cash + purchases_bank + vendor_cash + vendor_bank, 2),
            "cash": round(purchases_cash + vendor_cash, 2),
            "bank": round(purchases_bank + vendor_bank, 2),
        },
        "employeePayments": {
            "total": round(employee_cash + employee_bank, 2),
            "cash": round(employee_cash, 2),
            "bank": round(employee_bank, 2),
        },
        "saleReturns": {
            "total": round(sale_returns_cash + sale_returns_bank, 2),
            "cash": round(sale_returns_cash, 2),
            "bank": round(sale_returns_bank, 2),
        },
    }

    outflows = {
        "expenses": {
            "total": round(expenses_cash + expenses_bank, 2),
            "cash": round(expenses_cash, 2),
            "bank": round(expenses_bank, 2),
        },
        "purchases": {
            "total": round(purchases_cash + purchases_bank, 2),
            "cash": round(purchases_cash, 2),
            "bank": round(purchases_bank, 2),
        },
        "vendorPayments": {
            "total": round(vendor_cash + vendor_bank, 2),
            "cash": round(vendor_cash, 2),
            "bank": round(vendor_bank, 2),
        },
        "employeePayments": {
            "total": round(employee_cash + employee_bank, 2),
            "cash": round(employee_cash, 2),
            "bank": round(employee_bank, 2),
        },
        "saleReturns": {
            "total": round(sale_returns_cash + sale_returns_bank, 2),
            "cash": round(sale_returns_cash, 2),
            "bank": round(sale_returns_bank, 2),
        },
    }

    daily_cash_outflow = round(expenses_cash + purchases_cash + vendor_cash + employee_cash + sale_returns_cash, 2)
    daily_bank_outflow = round(expenses_bank + purchases_bank + vendor_bank + employee_bank + sale_returns_bank, 2)
    daily_outflow_total = round(daily_cash_outflow + daily_bank_outflow, 2)

    # Opening balance
    prior_closing = db.query(models.DayClosing).filter(
        models.DayClosing.business_date < biz_date
    ).order_by(models.DayClosing.business_date.desc()).first()

    cash_model = db.query(models.CashBalance).first()
    current_cash = float(cash_model.balance if cash_model else 0)

    if prior_closing:
        has_snapshot = True
        opening_cash_val = float(prior_closing.actual_cash)
    else:
        has_snapshot = False
        net_change_today = cash_total_col - daily_cash_outflow
        opening_cash_val = current_cash - net_change_today

    opening_balance = {
        "cash": round(opening_cash_val, 2),
        "bank": 0.0,
        "hasSnapshot": has_snapshot,
    }

    net_cash_in_hand = round(opening_cash_val + cash_total_col - daily_cash_outflow, 2)

    # Bank Accounts info & day movement
    bank_accounts = db.query(models.BankAccount).order_by(models.BankAccount.bank_name).all()
    bank_accounts_data = []
    bank_collections_data = []
    total_bank_movement = 0.0

    for b in bank_accounts:
        b_inflow = sum(
            float(t.amount) for t in txs
            if t.account_type == "bank" and t.bank_account_id == b.id
            and t.transaction_type in ["sale", "customer_receipt"]
        )
        b_outflow = sum(
            float(t.amount) for t in txs
            if t.account_type == "bank" and t.bank_account_id == b.id
            and t.transaction_type in ["expense", "purchase", "vendor_payment", "salary", "employee_payment"]
        )
        b_transfers_in = sum(
            float(t.amount) for t in txs
            if t.account_type == "bank" and t.bank_account_id == b.id
            and t.transaction_type == "bank_transfer_in"
        )
        b_transfers_out = sum(
            float(t.amount) for t in txs
            if t.account_type == "bank" and t.bank_account_id == b.id
            and t.transaction_type == "bank_transfer_out"
        )
        net_mov = round(b_inflow + b_transfers_in - b_outflow - b_transfers_out, 2)
        total_bank_movement += net_mov

        bank_accounts_data.append({
            "id": b.id,
            "name": b.bank_name or f"Bank #{b.id}",
            "accountNumber": b.account_number or "",
            "balance": net_mov,
        })
        bank_collections_data.append({
            "id": b.id,
            "name": b.bank_name or f"Bank #{b.id}",
            "accountNumber": b.account_number or "",
            "amount": round(b_inflow, 2),
        })

    # Unassigned bank activity
    unassigned_inflow = sum(
        float(t.amount) for t in txs
        if t.account_type == "bank" and not t.bank_account_id
        and t.transaction_type in ["sale", "customer_receipt"]
    )
    unassigned_outflow = sum(
        float(t.amount) for t in txs
        if t.account_type == "bank" and not t.bank_account_id
        and t.transaction_type in ["expense", "purchase", "vendor_payment", "salary", "employee_payment"]
    )
    unassigned_bank_balance = round(unassigned_inflow - unassigned_outflow, 2)
    unassigned_bank_collections = round(unassigned_inflow, 2)
    total_bank_movement += unassigned_bank_balance

    total_bank_balance = round(total_bank_movement, 2)
    combined_funds = round(net_cash_in_hand + total_bank_balance, 2)

    return {
        "selectedDate": str(biz_date),
        "collections": collections,
        "openingCash": opening_cash,
        "openingBalance": opening_balance,
        "dailyOutflows": daily_outflows,
        "outflows": outflows,
        "totalCashOutflows": daily_cash_outflow,
        "dailyOutflowTotal": daily_outflow_total,
        "dailyCashOutflow": daily_cash_outflow,
        "netCashInHand": net_cash_in_hand,
        "cashBalance": round(current_cash, 2),
        "bankAccounts": bank_accounts_data,
        "bankCollections": bank_collections_data,
        "unassignedBankBalance": unassigned_bank_balance,
        "unassignedBankCollections": unassigned_bank_collections,
        "totalBankBalance": total_bank_balance,
        "combinedFunds": combined_funds,
    }


@router.get("/reports/cashbook")
def get_cashbook_report(
    date: str = Query(...),
    db: Session = Depends(get_db)
):
    try:
        biz_date = datetime.strptime(date[:10], "%Y-%m-%d").date()
    except Exception:
        biz_date = datetime.now().date()
    return generate_cashbook_report(biz_date, db)


@router.get("/reports/day-closing")
def get_day_closing(date: str = Query(...), db: Session = Depends(get_db)):
    try:
        biz_date = datetime.strptime(date[:10], "%Y-%m-%d").date()
    except Exception:
        biz_date = datetime.now().date()

    cashbook_data = generate_cashbook_report(biz_date, db)

    day_start = f"{biz_date} 00:00:00"
    day_end = f"{biz_date} 23:59:59"

    sales_agg = db.query(
        func.count(models.Sale.id),
        func.coalesce(func.sum(models.Sale.total_amount), 0),
    ).filter(
        models.Sale.date >= day_start,
        models.Sale.date <= day_end,
    ).one()
    sales_count = int(sales_agg[0] or 0)
    sales_total = float(sales_agg[1] or 0)

    purchases_agg = db.query(
        func.count(models.Purchase.id),
        func.coalesce(func.sum(models.Purchase.total_amount), 0),
    ).filter(
        models.Purchase.date >= day_start,
        models.Purchase.date <= day_end,
    ).one()
    purchases_count = int(purchases_agg[0] or 0)
    purchases_total = float(purchases_agg[1] or 0)

    sale_returns_query = db.query(models.SaleReturn).filter(
        models.SaleReturn.date >= day_start,
        models.SaleReturn.date <= day_end
    ).all()
    sale_returns_count = len(sale_returns_query)
    sale_returns_total = sum(float(r.total_amount or 0) for r in sale_returns_query)

    purchase_returns_query = db.query(models.PurchaseReturn).filter(
        models.PurchaseReturn.date >= day_start,
        models.PurchaseReturn.date <= day_end
    ).all()
    purchase_returns_count = len(purchase_returns_query)
    purchase_returns_total = sum(float(r.total_amount or 0) for r in purchase_returns_query)

    closing_row = db.query(models.DayClosing).filter(models.DayClosing.business_date == biz_date).first()
    closing_dict = {
        "id": closing_row.id if closing_row else None,
        "actualCash": float(closing_row.actual_cash) if closing_row else None,
        "variance": float(closing_row.variance) if closing_row else None,
        "notes": closing_row.notes if closing_row else "",
        "closedAt": closing_row.closed_at.isoformat() if closing_row and closing_row.closed_at else None,
        "closedBy": closing_row.closed_by if closing_row else None,
        "closedByName": closing_row.closed_by_name if closing_row else None,
    }

    expenses_total = cashbook_data["outflows"]["expenses"]["total"]
    vendor_payments_total = cashbook_data["outflows"]["vendorPayments"]["total"]
    employee_payments_total = cashbook_data["outflows"]["employeePayments"]["total"]
    customer_receipts_total = (
        cashbook_data["collections"]["cashCustomerReceipts"] +
        cashbook_data["collections"]["bankCustomerReceipts"]
    )

    return {
        "businessDate": str(biz_date),
        "sales": {"count": sales_count, "total": round(sales_total, 2)},
        "saleReturns": {"count": sale_returns_count, "total": round(sale_returns_total, 2)},
        "purchases": {"count": purchases_count, "total": round(purchases_total, 2)},
        "purchaseReturns": {"count": purchase_returns_count, "total": round(purchase_returns_total, 2)},
        "expenses": round(expenses_total, 2),
        "vendorPayments": round(vendor_payments_total, 2),
        "employeePayments": round(employee_payments_total, 2),
        "customerReceipts": round(customer_receipts_total, 2),
        "cashbook": cashbook_data,
        "closing": closing_dict,
        "expectedCash": cashbook_data["netCashInHand"],
    }

@router.put("/reports/day-closing")
def save_day_closing(
    date: str = Query(...),
    data: Dict[str, Any] = None,
    db: Session = Depends(get_db)
):
    try:
        biz_date = datetime.strptime(date[:10], "%Y-%m-%d").date()
    except Exception:
        biz_date = datetime.now().date()

    actual_cash = Decimal(str(data.get("actualCash") or 0))
    notes = data.get("notes") or ""

    cashbook_data = generate_cashbook_report(biz_date, db)
    expected_cash = Decimal(str(cashbook_data["netCashInHand"]))
    variance = actual_cash - expected_cash

    closing = db.query(models.DayClosing).filter(models.DayClosing.business_date == biz_date).first()
    if not closing:
        closing = models.DayClosing(
            business_date=biz_date,
            actual_cash=actual_cash,
            variance=variance,
            notes=notes,
            closed_at=datetime.now()
        )
        db.add(closing)
    else:
        closing.actual_cash = actual_cash
        closing.variance = variance
        closing.notes = notes
        closing.closed_at = datetime.now()

    db.commit()
    db.refresh(closing)
    return get_day_closing(date=date, db=db)


# =========================================================================
# Customer & Vendor Purchase History / Analysis Report
# =========================================================================

@router.get("/reports/party-purchase-analysis")
def get_party_purchase_analysis(
    party_type: str = Query(..., description="'customer' or 'vendor'"),
    party_id: int = Query(..., description="Customer or Vendor ID"),
    start_date: Optional[str] = Query(None, alias="startDate"),
    end_date: Optional[str] = Query(None, alias="endDate"),
    category_id: Optional[int] = Query(None, alias="categoryId"),
    item_id: Optional[int] = Query(None, alias="itemId"),
    db: Session = Depends(get_db)
):
    party_type = (party_type or "").lower().strip()
    
    # 1. Fetch Party Information
    if party_type == "customer":
        party = db.get(models.Customer, party_id)
        if not party:
            raise HTTPException(status_code=404, detail="Customer not found")
        party_info = {
            "id": party.id,
            "name": party.name,
            "phone": party.phone or "—",
            "address": party.address or "—",
            "pendingBalance": float(party.pending_balance or 0),
            "partyType": "Customer"
        }
    elif party_type == "vendor":
        party = db.get(models.Vendor, party_id)
        if not party:
            raise HTTPException(status_code=404, detail="Vendor not found")
        party_info = {
            "id": party.id,
            "name": party.name,
            "phone": party.contact or "—",
            "address": party.address or "—",
            "distributorName": party.distributor_name or "—",
            "pendingBalance": float(party.pending_balance or 0),
            "partyType": "Vendor"
        }
    else:
        raise HTTPException(status_code=400, detail="Invalid party_type. Must be 'customer' or 'vendor'.")

    all_tx_lines = []

    # 2. Query Lifetime Transactions
    if party_type == "customer":
        # Sales
        sale_items = db.query(models.SaleItem).join(models.Sale, models.SaleItem.sale_id == models.Sale.id)\
            .filter(models.Sale.customer_id == party_id)\
            .options(
                joinedload(models.SaleItem.item).joinedload(models.Item.category),
                joinedload(models.SaleItem.sale)
            ).all()

        for si in sale_items:
            s = si.sale
            it = si.item
            if not it:
                continue
            cat_name = it.category.name if it.category else (it.category_name or "General")
            cat_id = it.category_id or (it.category.id if it.category else None)

            paid = float(s.paid_amount or 0)
            tot = float(s.total_amount or 0)
            if paid >= tot and tot > 0:
                p_status = "Paid"
            elif paid > 0:
                p_status = "Partial"
            else:
                p_status = "Unpaid"

            all_tx_lines.append({
                "type": "Sale",
                "txId": s.id,
                "invoiceNumber": f"INV-{s.id}",
                "date": s.date,
                "itemId": it.id,
                "itemName": it.name,
                "itemNameUrdu": it.name_urdu or "",
                "barcode": it.barcode or "—",
                "categoryId": cat_id,
                "categoryName": cat_name,
                "quantity": float(si.quantity),
                "unitPrice": float(si.rate),
                "discount": float(s.discount or 0),
                "total": float(si.total),
                "paymentStatus": p_status
            })

        # Sale Returns
        sale_returns = db.query(models.SaleReturnItem).join(models.SaleReturn, models.SaleReturnItem.return_id == models.SaleReturn.id)\
            .filter(models.SaleReturn.customer_id == party_id)\
            .options(
                joinedload(models.SaleReturnItem.item).joinedload(models.Item.category),
                joinedload(models.SaleReturnItem.sale_return)
            ).all()

        for sri in sale_returns:
            sr = sri.sale_return
            it = sri.item
            if not it:
                continue
            cat_name = it.category.name if it.category else (it.category_name or "General")
            cat_id = it.category_id or (it.category.id if it.category else None)

            all_tx_lines.append({
                "type": "Return",
                "txId": sr.id,
                "invoiceNumber": f"RET-{sr.id}",
                "date": sr.date,
                "itemId": it.id,
                "itemName": it.name,
                "itemNameUrdu": it.name_urdu or "",
                "barcode": it.barcode or "—",
                "categoryId": cat_id,
                "categoryName": cat_name,
                "quantity": -float(sri.quantity),
                "unitPrice": float(sri.rate),
                "discount": 0.0,
                "total": -float(sri.total),
                "paymentStatus": "Refunded"
            })

    else:
        # Purchases
        purch_items = db.query(models.PurchaseItem).join(models.Purchase, models.PurchaseItem.purchase_id == models.Purchase.id)\
            .filter(models.Purchase.vendor_id == party_id)\
            .options(
                joinedload(models.PurchaseItem.item).joinedload(models.Item.category),
                joinedload(models.PurchaseItem.purchase)
            ).all()

        for pi in purch_items:
            p = pi.purchase
            it = pi.item
            if not it:
                continue
            cat_name = it.category.name if it.category else (it.category_name or "General")
            cat_id = it.category_id or (it.category.id if it.category else None)

            paid = float(p.paid_amount or 0)
            tot = float(p.total_amount or 0)
            if paid >= tot and tot > 0:
                p_status = "Paid"
            elif paid > 0:
                p_status = "Partial"
            else:
                p_status = "Unpaid"

            all_tx_lines.append({
                "type": "Purchase",
                "txId": p.id,
                "invoiceNumber": f"PUR-{p.id}",
                "date": p.date,
                "itemId": it.id,
                "itemName": it.name,
                "itemNameUrdu": it.name_urdu or "",
                "barcode": it.barcode or "—",
                "categoryId": cat_id,
                "categoryName": cat_name,
                "quantity": float(pi.quantity),
                "unitPrice": float(pi.cost),
                "discount": float(p.discount or 0),
                "total": float(pi.total),
                "paymentStatus": p_status
            })

        # Purchase Returns
        purch_returns = db.query(models.PurchaseReturnItem).join(models.PurchaseReturn, models.PurchaseReturnItem.return_id == models.PurchaseReturn.id)\
            .filter(models.PurchaseReturn.vendor_id == party_id)\
            .options(
                joinedload(models.PurchaseReturnItem.item).joinedload(models.Item.category),
                joinedload(models.PurchaseReturnItem.purchase_return)
            ).all()

        for pri in purch_returns:
            pr = pri.purchase_return
            it = pri.item
            if not it:
                continue
            cat_name = it.category.name if it.category else (it.category_name or "General")
            cat_id = it.category_id or (it.category.id if it.category else None)

            all_tx_lines.append({
                "type": "Purchase Return",
                "txId": pr.id,
                "invoiceNumber": f"PRET-{pr.id}",
                "date": pr.date,
                "itemId": it.id,
                "itemName": it.name,
                "itemNameUrdu": it.name_urdu or "",
                "barcode": it.barcode or "—",
                "categoryId": cat_id,
                "categoryName": cat_name,
                "quantity": -float(pri.quantity),
                "unitPrice": float(pri.cost),
                "discount": 0.0,
                "total": -float(pri.total),
                "paymentStatus": "Refunded"
            })

    # Sort chronological
    all_tx_lines.sort(key=lambda x: x["date"] or datetime.min)

    # 3. Compute Lifetime Summary
    lifetime_items_map = defaultdict(list)
    lifetime_cats_map = defaultdict(list)
    lifetime_tx_ids = set()

    for line in all_tx_lines:
        lifetime_items_map[line["itemId"]].append(line)
        lifetime_cats_map[line["categoryName"]].append(line)
        lifetime_tx_ids.add((line["type"], line["txId"]))

    lifetime_total_qty = sum(l["quantity"] for l in all_tx_lines)
    lifetime_total_amt = sum(l["total"] for l in all_tx_lines)
    first_tx_date = all_tx_lines[0]["date"].strftime("%Y-%m-%d %H:%M") if all_tx_lines else None
    last_tx_date = all_tx_lines[-1]["date"].strftime("%Y-%m-%d %H:%M") if all_tx_lines else None

    lifetime_summary = {
        "totalProducts": len(lifetime_items_map),
        "totalQuantity": round(lifetime_total_qty, 2),
        "totalTransactions": len(lifetime_tx_ids),
        "totalAmount": round(lifetime_total_amt, 2),
        "firstTransactionDate": first_tx_date,
        "lastTransactionDate": last_tx_date
    }

    # 4. Filter Transactions
    filtered_lines = all_tx_lines
    if start_date:
        try:
            s_dt = datetime.strptime(start_date, "%Y-%m-%d")
            filtered_lines = [l for l in filtered_lines if l["date"] and l["date"] >= s_dt]
        except Exception:
            pass
    if end_date:
        try:
            e_dt = datetime.strptime(f"{end_date} 23:59:59", "%Y-%m-%d %H:%M:%S")
            filtered_lines = [l for l in filtered_lines if l["date"] and l["date"] <= e_dt]
        except Exception:
            pass
    if category_id:
        filtered_lines = [l for l in filtered_lines if l["categoryId"] == int(category_id)]
    if item_id:
        filtered_lines = [l for l in filtered_lines if l["itemId"] == int(item_id)]

    filtered_items_map = defaultdict(list)
    filtered_cats_map = defaultdict(list)
    filtered_tx_ids = set()

    for line in filtered_lines:
        filtered_items_map[line["itemId"]].append(line)
        filtered_cats_map[line["categoryName"]].append(line)
        filtered_tx_ids.add((line["type"], line["txId"]))

    filtered_total_qty = sum(l["quantity"] for l in filtered_lines)
    filtered_total_amt = sum(l["total"] for l in filtered_lines)
    f_first_date = filtered_lines[0]["date"].strftime("%Y-%m-%d %H:%M") if filtered_lines else None
    f_last_date = filtered_lines[-1]["date"].strftime("%Y-%m-%d %H:%M") if filtered_lines else None

    filtered_summary = {
        "totalProducts": len(filtered_items_map),
        "totalQuantity": round(filtered_total_qty, 2),
        "totalTransactions": len(filtered_tx_ids),
        "totalAmount": round(filtered_total_amt, 2),
        "firstTransactionDate": f_first_date,
        "lastTransactionDate": f_last_date
    }

    # 5. Build Product-Wise List
    product_rows = []
    # If date filter or category/item filter is applied, iterate over lifetime items so both filtered and lifetime are present
    for it_id, l_lines in lifetime_items_map.items():
        sample = l_lines[0]
        # Check if category_id or item_id filter excludes this product
        if category_id and sample["categoryId"] != int(category_id):
            continue
        if item_id and it_id != int(item_id):
            continue

        f_lines = filtered_items_map.get(it_id, [])

        f_qty = sum(l["quantity"] for l in f_lines)
        f_amt = sum(l["total"] for l in f_lines)
        l_qty = sum(l["quantity"] for l in l_lines)
        l_amt = sum(l["total"] for l in l_lines)

        p_first = l_lines[0]["date"].strftime("%Y-%m-%d %H:%M") if l_lines else None
        p_last = l_lines[-1]["date"].strftime("%Y-%m-%d %H:%M") if l_lines else None

        # Display transactions for this product (filtered if date filter active, else lifetime)
        display_txs = f_lines if (start_date or end_date) else l_lines
        formatted_txs = []
        for tx in sorted(display_txs, key=lambda x: x["date"], reverse=True):
            formatted_txs.append({
                "type": tx["type"],
                "txId": tx["txId"],
                "invoiceNumber": tx["invoiceNumber"],
                "date": tx["date"].strftime("%Y-%m-%d %H:%M") if tx["date"] else "",
                "quantity": round(tx["quantity"], 2),
                "unitPrice": round(tx["unitPrice"], 2),
                "discount": round(tx["discount"], 2),
                "totalAmount": round(tx["total"], 2),
                "paymentStatus": tx["paymentStatus"]
            })

        product_rows.append({
            "itemId": it_id,
            "itemName": sample["itemName"],
            "itemNameUrdu": sample["itemNameUrdu"],
            "barcode": sample["barcode"],
            "categoryId": sample["categoryId"],
            "categoryName": sample["categoryName"],
            "filteredQuantity": round(f_qty, 2),
            "filteredAmount": round(f_amt, 2),
            "filteredAvgPrice": round(f_amt / f_qty, 2) if f_qty else 0.0,
            "lifetimeQuantity": round(l_qty, 2),
            "lifetimeAmount": round(l_amt, 2),
            "lifetimeAvgPrice": round(l_amt / l_qty, 2) if l_qty else 0.0,
            "firstPurchaseDate": p_first,
            "lastPurchaseDate": p_last,
            "hasFilteredActivity": len(f_lines) > 0,
            "transactions": formatted_txs
        })

    # Sort products by highest filtered amount, or lifetime amount
    product_rows.sort(key=lambda x: (x["filteredAmount"], x["lifetimeAmount"]), reverse=True)

    # 6. Build Category-Wise List
    category_rows = []
    for c_name, l_lines in lifetime_cats_map.items():
        sample = l_lines[0]
        if category_id and sample["categoryId"] != int(category_id):
            continue

        f_lines = filtered_cats_map.get(c_name, [])

        f_qty = sum(l["quantity"] for l in f_lines)
        f_amt = sum(l["total"] for l in f_lines)
        l_qty = sum(l["quantity"] for l in l_lines)
        l_amt = sum(l["total"] for l in l_lines)

        f_prod_count = len(set(l["itemId"] for l in f_lines))
        l_prod_count = len(set(l["itemId"] for l in l_lines))

        c_first = l_lines[0]["date"].strftime("%Y-%m-%d %H:%M") if l_lines else None
        c_last = l_lines[-1]["date"].strftime("%Y-%m-%d %H:%M") if l_lines else None

        # Products under this category
        cat_item_lines = defaultdict(list)
        for l in (f_lines if (start_date or end_date) else l_lines):
            cat_item_lines[l["itemId"]].append(l)

        cat_products = []
        for it_id, lines in cat_item_lines.items():
            it_sample = lines[0]
            cat_products.append({
                "itemId": it_id,
                "itemName": it_sample["itemName"],
                "itemNameUrdu": it_sample["itemNameUrdu"],
                "barcode": it_sample["barcode"],
                "quantity": round(sum(x["quantity"] for x in lines), 2),
                "totalAmount": round(sum(x["total"] for x in lines), 2)
            })

        display_txs = f_lines if (start_date or end_date) else l_lines
        formatted_txs = []
        for tx in sorted(display_txs, key=lambda x: x["date"], reverse=True):
            formatted_txs.append({
                "type": tx["type"],
                "txId": tx["txId"],
                "invoiceNumber": tx["invoiceNumber"],
                "date": tx["date"].strftime("%Y-%m-%d %H:%M") if tx["date"] else "",
                "itemName": tx["itemName"],
                "quantity": round(tx["quantity"], 2),
                "unitPrice": round(tx["unitPrice"], 2),
                "discount": round(tx["discount"], 2),
                "totalAmount": round(tx["total"], 2),
                "paymentStatus": tx["paymentStatus"]
            })

        f_tx_count = len(set((x["type"], x["txId"]) for x in f_lines))
        category_rows.append({
            "categoryId": sample["categoryId"],
            "categoryName": c_name,
            "filteredProductCount": f_prod_count,
            "filteredQuantity": round(f_qty, 2),
            "filteredAmount": round(f_amt, 2),
            "filteredAvgTransactionValue": round(f_amt / f_tx_count, 2) if f_tx_count else 0.0,
            "lifetimeProductCount": l_prod_count,
            "lifetimeQuantity": round(l_qty, 2),
            "lifetimeAmount": round(l_amt, 2),
            "firstTransactionDate": c_first,
            "lastTransactionDate": c_last,
            "hasFilteredActivity": len(f_lines) > 0,
            "products": cat_products,
            "transactions": formatted_txs
        })

    category_rows.sort(key=lambda x: (x["filteredAmount"], x["lifetimeAmount"]), reverse=True)

    return {
        "party": party_info,
        "lifetimeSummary": lifetime_summary,
        "filteredSummary": filtered_summary,
        "products": product_rows,
        "categories": category_rows
    }


# =========================================================================
# 5. Manufacturer-Wise Product Sales Analysis
# =========================================================================

@router.get("/reports/manufacturer-sales-analysis")
def get_manufacturer_sales_analysis(
    manufacturer_id: Optional[str] = Query(None, alias="manufacturerId"),
    start_date: Optional[str] = Query(None, alias="startDate"),
    end_date: Optional[str] = Query(None, alias="endDate"),
    item_id: Optional[int] = Query(None, alias="itemId"),
    db: Session = Depends(get_db)
):
    # 1. Fetch all manufacturers
    manufacturers = db.query(models.Manufacturer).order_by(models.Manufacturer.name).all()
    mfg_by_id = {m.id: m for m in manufacturers}
    mfg_by_lower_name = {m.name.strip().lower(): m for m in manufacturers}

    # 2. Fetch all active catalog items
    all_items = db.query(models.Item).options(joinedload(models.Item.category)).all()

    item_mfg_map = {}
    mfg_catalog_items = defaultdict(list)
    known_mfg_names = set(m.name for m in manufacturers)

    for it in all_items:
        m_id = it.manufacturer_id
        m_name = (it.manufacturer_name or "").strip()

        if not m_id and m_name and m_name.lower() in mfg_by_lower_name:
            m_id = mfg_by_lower_name[m_name.lower()].id

        if m_id and m_id in mfg_by_id:
            m_name = mfg_by_id[m_id].name
        elif not m_name:
            m_name = "Unassigned"

        known_mfg_names.add(m_name)
        item_data = {
            "itemId": it.id,
            "itemName": it.name,
            "itemNameUrdu": it.name_urdu or "",
            "barcode": it.barcode or "—",
            "categoryName": it.category.name if it.category else (it.category_name or "General"),
            "manufacturerId": m_id,
            "manufacturerName": m_name,
            "primaryUnit": it.primary_unit or "Carton",
            "secondaryUnit": it.secondary_unit or "Piece",
            "unitsInPrimary": it.units_in_primary or 1,
            "stock": float(it.stock or 0),
            "isActive": it.is_active
        }
        item_mfg_map[it.id] = item_data
        mfg_catalog_items[m_name].append(item_data)

    # Build allManufacturers dropdown list
    all_manufacturers_list = []
    for m in manufacturers:
        all_manufacturers_list.append({
            "id": m.id,
            "name": m.name,
            "totalCatalogProducts": len(mfg_catalog_items[m.name])
        })
    for name in sorted(known_mfg_names):
        if not any(m["name"].lower() == name.lower() for m in all_manufacturers_list):
            all_manufacturers_list.append({
                "id": f"name_{name}",
                "name": name,
                "totalCatalogProducts": len(mfg_catalog_items[name])
            })

    # 3. Determine Selected Scope
    is_all_mfg = (not manufacturer_id or str(manufacturer_id).strip().lower() in ["all", "0", "none", ""])
    selected_mfg_name = "All Manufacturers"
    selected_mfg_id = "all"

    if not is_all_mfg:
        target = str(manufacturer_id).strip()
        matched_mfg = None
        if target.isdigit():
            matched_mfg = mfg_by_id.get(int(target))
        if not matched_mfg:
            for m in all_manufacturers_list:
                if str(m["id"]) == target or m["name"].lower() == target.lower():
                    matched_mfg = m
                    break
        if matched_mfg:
            selected_mfg_id = matched_mfg["id"] if isinstance(matched_mfg, dict) else matched_mfg.id
            selected_mfg_name = matched_mfg["name"] if isinstance(matched_mfg, dict) else matched_mfg.name
        else:
            selected_mfg_name = target
            selected_mfg_id = target

    # 4. Parse Dates
    s_dt = None
    e_dt = None
    if start_date:
        try:
            s_dt = datetime.strptime(start_date, "%Y-%m-%d")
        except Exception:
            pass
    if end_date:
        try:
            e_dt = datetime.strptime(f"{end_date} 23:59:59.999999", "%Y-%m-%d %H:%M:%S.%f")
        except Exception:
            pass

    # 5. Query Sales and Returns
    sales_query = db.query(models.SaleItem).join(models.Sale).options(
        joinedload(models.SaleItem.sale).joinedload(models.Sale.customer),
        joinedload(models.SaleItem.item).joinedload(models.Item.category)
    )
    returns_query = db.query(models.SaleReturnItem).join(models.SaleReturn).options(
        joinedload(models.SaleReturnItem.sale_return).joinedload(models.SaleReturn.customer),
        joinedload(models.SaleReturnItem.item).joinedload(models.Item.category)
    )

    sale_items = sales_query.all()
    return_items = returns_query.all()

    # Data structures for aggregation
    mfg_item_stats = defaultdict(lambda: defaultdict(lambda: {
        "grossQty": 0.0,
        "returnQty": 0.0,
        "grossSales": 0.0,
        "returnAmount": 0.0,
        "txCount": 0,
        "firstDate": None,
        "lastDate": None,
        "transactions": []
    }))

    daily_trends = defaultdict(lambda: {"grossSales": 0.0, "returns": 0.0, "netSales": 0.0, "quantity": 0.0})

    mfg_comparison_map = defaultdict(lambda: {
        "productsSold": set(),
        "grossQty": 0.0,
        "grossSales": 0.0,
        "returnQty": 0.0,
        "returnsValue": 0.0,
        "salesTxIds": set(),
        "returnTxIds": set()
    })

    selected_scope_txs = []

    # Process Sales
    for si in sale_items:
        s = si.sale
        if not s or not s.date:
            continue

        s_date = s.date.replace(tzinfo=None) if getattr(s.date, "tzinfo", None) else s.date
        if s_dt and s_date < s_dt:
            continue
        if e_dt and s_date > e_dt:
            continue

        item_info = item_mfg_map.get(si.item_id)
        if not item_info:
            continue

        m_name = item_info["manufacturerName"]
        qty = float(si.quantity or 0)
        rate = float(si.rate or 0)
        line_total = float(si.total or 0)
        customer_name = s.customer.name if s.customer else "Walk-in Customer"
        date_str = s_date.strftime("%Y-%m-%d %H:%M")
        day_str = s_date.strftime("%Y-%m-%d")

        # Record for comparison
        mfg_comp = mfg_comparison_map[m_name]
        mfg_comp["productsSold"].add(si.item_id)
        mfg_comp["grossQty"] += qty
        mfg_comp["grossSales"] += line_total
        mfg_comp["salesTxIds"].add(s.id)

        # Check if in selected scope
        is_in_selected_scope = is_all_mfg or (m_name.lower() == selected_mfg_name.lower())
        if is_in_selected_scope and (not item_id or si.item_id == item_id):
            daily_trends[day_str]["grossSales"] += line_total
            daily_trends[day_str]["netSales"] += line_total
            daily_trends[day_str]["quantity"] += qty

            tx_entry = {
                "type": "Sale",
                "txId": s.id,
                "invoiceNumber": f"INV-{s.id}",
                "date": date_str,
                "rawDate": s_date,
                "itemId": si.item_id,
                "itemName": item_info["itemName"],
                "itemNameUrdu": item_info["itemNameUrdu"],
                "customerName": customer_name,
                "quantity": qty,
                "unitPrice": rate,
                "discount": float(s.discount or 0),
                "grossAmount": line_total,
                "returnQuantity": 0.0,
                "returnAmount": 0.0,
                "netAmount": line_total
            }
            selected_scope_txs.append(tx_entry)

            p_stat = mfg_item_stats[m_name][si.item_id]
            p_stat["grossQty"] += qty
            p_stat["grossSales"] += line_total
            p_stat["txCount"] += 1
            p_stat["transactions"].append(tx_entry)
            if not p_stat["firstDate"] or s_date < p_stat["firstDate"]:
                p_stat["firstDate"] = s_date
            if not p_stat["lastDate"] or s_date > p_stat["lastDate"]:
                p_stat["lastDate"] = s_date

    # Process Returns
    for sri in return_items:
        sr = sri.sale_return
        if not sr or not sr.date:
            continue

        sr_date = sr.date.replace(tzinfo=None) if getattr(sr.date, "tzinfo", None) else sr.date
        if s_dt and sr_date < s_dt:
            continue
        if e_dt and sr_date > e_dt:
            continue

        item_info = item_mfg_map.get(sri.item_id)
        if not item_info:
            continue

        m_name = item_info["manufacturerName"]
        qty = float(sri.quantity or 0)
        rate = float(sri.rate or 0)
        line_total = float(sri.total or 0)
        customer_name = sr.customer.name if sr.customer else "Walk-in Customer"
        date_str = sr_date.strftime("%Y-%m-%d %H:%M")
        day_str = sr_date.strftime("%Y-%m-%d")

        mfg_comp = mfg_comparison_map[m_name]
        mfg_comp["returnQty"] += qty
        mfg_comp["returnsValue"] += line_total
        mfg_comp["returnTxIds"].add(sr.id)

        is_in_selected_scope = is_all_mfg or (m_name.lower() == selected_mfg_name.lower())
        if is_in_selected_scope and (not item_id or sri.item_id == item_id):
            daily_trends[day_str]["returns"] += line_total
            daily_trends[day_str]["netSales"] -= line_total
            daily_trends[day_str]["quantity"] -= qty

            tx_entry = {
                "type": "Return",
                "txId": sr.id,
                "invoiceNumber": f"RET-{sr.id}",
                "date": date_str,
                "rawDate": sr_date,
                "itemId": sri.item_id,
                "itemName": item_info["itemName"],
                "itemNameUrdu": item_info["itemNameUrdu"],
                "customerName": customer_name,
                "quantity": -qty,
                "unitPrice": rate,
                "discount": 0.0,
                "grossAmount": 0.0,
                "returnQuantity": qty,
                "returnAmount": line_total,
                "netAmount": -line_total
            }
            selected_scope_txs.append(tx_entry)

            p_stat = mfg_item_stats[m_name][sri.item_id]
            p_stat["returnQty"] += qty
            p_stat["returnAmount"] += line_total
            p_stat["txCount"] += 1
            p_stat["transactions"].append(tx_entry)
            if not p_stat["firstDate"] or sr_date < p_stat["firstDate"]:
                p_stat["firstDate"] = sr_date
            if not p_stat["lastDate"] or sr_date > p_stat["lastDate"]:
                p_stat["lastDate"] = sr_date

    # Sort selected scope transactions chronologically descending (newest first)
    selected_scope_txs.sort(key=lambda x: x["rawDate"], reverse=True)
    for tx in selected_scope_txs:
        tx.pop("rawDate", None)

    # 6. Build Product Breakdown
    product_rows = []
    if is_all_mfg:
        relevant_items = all_items
    else:
        relevant_items = mfg_catalog_items.get(selected_mfg_name, [])

    for it in relevant_items:
        it_id = it.id if hasattr(it, "id") else it["itemId"]
        item_info = item_mfg_map.get(it_id)
        if not item_info:
            continue

        m_name = item_info["manufacturerName"]
        stats = mfg_item_stats[m_name].get(it_id, {
            "grossQty": 0.0,
            "returnQty": 0.0,
            "grossSales": 0.0,
            "returnAmount": 0.0,
            "txCount": 0,
            "firstDate": None,
            "lastDate": None,
            "transactions": []
        })

        gross_qty = stats["grossQty"]
        ret_qty = stats["returnQty"]
        net_qty = gross_qty - ret_qty
        gross_sales = stats["grossSales"]
        ret_val = stats["returnAmount"]
        net_sales = gross_sales - ret_val
        avg_price = (gross_sales / gross_qty) if gross_qty > 0 else 0.0

        p_txs = sorted(stats["transactions"], key=lambda x: x.get("rawDate", x.get("date", "")), reverse=True)

        product_rows.append({
            "itemId": it_id,
            "itemName": item_info["itemName"],
            "itemNameUrdu": item_info["itemNameUrdu"],
            "barcode": item_info["barcode"],
            "categoryName": item_info["categoryName"],
            "manufacturerId": item_info["manufacturerId"],
            "manufacturerName": m_name,
            "primaryUnit": item_info["primaryUnit"],
            "secondaryUnit": item_info["secondaryUnit"],
            "unitsInPrimary": item_info["unitsInPrimary"],
            "stock": item_info["stock"],
            "grossQuantitySold": round(gross_qty, 2),
            "totalReturnedQuantity": round(ret_qty, 2),
            "netQuantitySold": round(net_qty, 2),
            "averageSellingPrice": round(avg_price, 2),
            "grossSales": round(gross_sales, 2),
            "totalReturnsValue": round(ret_val, 2),
            "netSalesRevenue": round(net_sales, 2),
            "firstSaleDate": stats["firstDate"].strftime("%Y-%m-%d %H:%M") if stats["firstDate"] else None,
            "lastSaleDate": stats["lastDate"].strftime("%Y-%m-%d %H:%M") if stats["lastDate"] else None,
            "totalTransactions": stats["txCount"],
            "hasSales": (gross_qty > 0 or ret_qty > 0),
            "transactions": p_txs
        })

    # Sort products by netSalesRevenue descending by default
    product_rows.sort(key=lambda x: x["netSalesRevenue"], reverse=True)

    # 7. Build Manufacturer Comparison Rows
    manufacturer_comparison = []
    for m in all_manufacturers_list:
        name = m["name"]
        comp = mfg_comparison_map[name]
        g_qty = comp["grossQty"]
        r_qty = comp["returnQty"]
        n_qty = g_qty - r_qty
        g_sales = comp["grossSales"]
        r_val = comp["returnsValue"]
        n_sales = g_sales - r_val
        total_tx = len(comp["salesTxIds"].union(comp["returnTxIds"]))

        manufacturer_comparison.append({
            "manufacturerId": m["id"],
            "manufacturerName": name,
            "totalCatalogProducts": m["totalCatalogProducts"],
            "totalProductsSold": len(comp["productsSold"]),
            "totalQuantitySold": round(g_qty, 2),
            "totalSalesRevenue": round(g_sales, 2),
            "totalReturnedQuantity": round(r_qty, 2),
            "totalReturnsValue": round(r_val, 2),
            "netQuantitySold": round(n_qty, 2),
            "netSalesRevenue": round(n_sales, 2),
            "totalTransactions": total_tx
        })

    # Sort comparison by netSalesRevenue descending
    manufacturer_comparison.sort(key=lambda x: x["netSalesRevenue"], reverse=True)

    # 8. Compute Overall Summary for Selected Scope
    total_diff_prods_sold = sum(1 for p in product_rows if p["hasSales"])
    total_qty_sold = sum(p["grossQuantitySold"] for p in product_rows)
    total_ret_qty = sum(p["totalReturnedQuantity"] for p in product_rows)
    total_gross_rev = sum(p["grossSales"] for p in product_rows)
    total_ret_val = sum(p["totalReturnsValue"] for p in product_rows)
    net_qty = total_qty_sold - total_ret_qty
    net_rev = total_gross_rev - total_ret_val

    all_dates = [tx["date"] for tx in selected_scope_txs if tx.get("date")]
    first_date = min(all_dates) if all_dates else None
    last_date = max(all_dates) if all_dates else None
    unique_tx_count = len(set(tx["invoiceNumber"] for tx in selected_scope_txs))

    summary = {
        "manufacturerName": selected_mfg_name,
        "totalCatalogProducts": len(product_rows),
        "totalProductsSold": total_diff_prods_sold,
        "totalQuantitySold": round(total_qty_sold, 2),
        "totalSalesRevenue": round(total_gross_rev, 2),
        "totalSalesTransactions": unique_tx_count,
        "totalReturnedQuantity": round(total_ret_qty, 2),
        "totalReturnsValue": round(total_ret_val, 2),
        "netQuantitySold": round(net_qty, 2),
        "netSalesRevenue": round(net_rev, 2),
        "firstSaleDate": first_date,
        "lastSaleDate": last_date
    }

    # 9. Format Sales Trends List
    sorted_trend_dates = sorted(daily_trends.keys())
    sales_trends = [
        {
            "date": d,
            "grossSales": round(daily_trends[d]["grossSales"], 2),
            "returns": round(daily_trends[d]["returns"], 2),
            "netSales": round(daily_trends[d]["netSales"], 2),
            "quantity": round(daily_trends[d]["quantity"], 2)
        }
        for d in sorted_trend_dates
    ]

    # 10. Top 10 Best Selling Products
    top_products = [
        {
            "itemName": p["itemName"],
            "barcode": p["barcode"],
            "categoryName": p["categoryName"],
            "netQuantitySold": p["netQuantitySold"],
            "netSalesRevenue": p["netSalesRevenue"],
            "grossSales": p["grossSales"],
            "returnsValue": p["totalReturnsValue"]
        }
        for p in product_rows if p["netSalesRevenue"] > 0
    ][:10]

    return {
        "selectedManufacturer": {
            "id": selected_mfg_id,
            "name": selected_mfg_name
        },
        "allManufacturers": all_manufacturers_list,
        "summary": summary,
        "products": product_rows,
        "manufacturerComparison": manufacturer_comparison,
        "topProducts": top_products,
        "salesTrends": sales_trends,
        "allTransactions": selected_scope_txs
    }

