from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import func, or_, asc, desc, case
from sqlalchemy.orm import Session, selectinload
from sqlalchemy.exc import IntegrityError
from typing import List, Optional, Dict, Any
from decimal import Decimal
from backend.database import get_db
from backend import models, schemas
from backend.api.auth import require_admin, get_current_user
from backend.security.audit import record_audit_log
from pydantic import BaseModel, Field, AliasChoices, ConfigDict, field_validator

router = APIRouter(tags=["Inventory"])

# ---- Categories ----

@router.get("/categories", response_model=List[schemas.Category])
def get_categories(db: Session = Depends(get_db)):
    return db.query(models.Category).all()

@router.post("/categories", response_model=schemas.Category)
def create_category(category: schemas.CategoryCreate, db: Session = Depends(get_db)):
    db_category = models.Category(**category.model_dump())
    db.add(db_category)
    db.commit()
    db.refresh(db_category)
    return db_category

@router.put("/categories/{category_id}", response_model=schemas.Category)
def update_category(category_id: int, category: schemas.CategoryUpdate, db: Session = Depends(get_db)):
    db_category = db.query(models.Category).filter(models.Category.id == category_id).first()
    if not db_category:
        raise HTTPException(status_code=404, detail="Category not found")
    for k, v in category.model_dump(exclude_unset=True).items():
        setattr(db_category, k, v)
    db.commit()
    db.refresh(db_category)
    return db_category

@router.delete("/categories/{category_id}", dependencies=[Depends(require_admin)])
def delete_category(category_id: int, db: Session = Depends(get_db)):
    db_category = db.query(models.Category).filter(models.Category.id == category_id).first()
    if not db_category:
        raise HTTPException(status_code=404, detail="Category not found")
    db.delete(db_category)
    db.commit()
    return {"ok": True}

# ---- Manufacturers ----

@router.get("/manufacturers", response_model=List[schemas.Manufacturer])
def get_manufacturers(db: Session = Depends(get_db)):
    return db.query(models.Manufacturer).all()

@router.post("/manufacturers", response_model=schemas.Manufacturer)
def create_manufacturer(manufacturer: schemas.ManufacturerCreate, db: Session = Depends(get_db)):
    db_manufacturer = models.Manufacturer(**manufacturer.model_dump())
    db.add(db_manufacturer)
    db.commit()
    db.refresh(db_manufacturer)
    return db_manufacturer

@router.put("/manufacturers/{manufacturer_id}", response_model=schemas.Manufacturer)
def update_manufacturer(manufacturer_id: int, manufacturer: schemas.ManufacturerUpdate, db: Session = Depends(get_db)):
    db_manufacturer = db.query(models.Manufacturer).filter(models.Manufacturer.id == manufacturer_id).first()
    if not db_manufacturer:
        raise HTTPException(status_code=404, detail="Manufacturer not found")
    for k, v in manufacturer.model_dump(exclude_unset=True).items():
        setattr(db_manufacturer, k, v)
    db.commit()
    db.refresh(db_manufacturer)
    return db_manufacturer

@router.delete("/manufacturers/{manufacturer_id}", dependencies=[Depends(require_admin)])
def delete_manufacturer(manufacturer_id: int, db: Session = Depends(get_db)):
    db_manufacturer = db.query(models.Manufacturer).filter(models.Manufacturer.id == manufacturer_id).first()
    if not db_manufacturer:
        raise HTTPException(status_code=404, detail="Manufacturer not found")
    db.delete(db_manufacturer)
    db.commit()
    return {"ok": True}

# ---- Price Groups ----

@router.get("/price-groups", response_model=List[schemas.PriceGroup])
def get_price_groups(db: Session = Depends(get_db)):
    return db.query(models.PriceGroup).all()

@router.post("/price-groups", response_model=schemas.PriceGroup)
def create_price_group(price_group: schemas.PriceGroupCreate, db: Session = Depends(get_db)):
    db_price_group = models.PriceGroup(**price_group.model_dump())
    db.add(db_price_group)
    db.commit()
    db.refresh(db_price_group)
    return db_price_group

@router.put("/price-groups/{price_group_id}", response_model=schemas.PriceGroup)
def update_price_group(price_group_id: int, price_group: schemas.PriceGroupUpdate, db: Session = Depends(get_db)):
    db_price_group = db.query(models.PriceGroup).filter(models.PriceGroup.id == price_group_id).first()
    if not db_price_group:
        raise HTTPException(status_code=404, detail="Price Group not found")
    for k, v in price_group.model_dump(exclude_unset=True).items():
        setattr(db_price_group, k, v)
    db.commit()
    db.refresh(db_price_group)
    return db_price_group

@router.delete("/price-groups/{price_group_id}", dependencies=[Depends(require_admin)])
def delete_price_group(price_group_id: int, db: Session = Depends(get_db)):
    db_price_group = db.query(models.PriceGroup).filter(models.PriceGroup.id == price_group_id).first()
    if not db_price_group:
        raise HTTPException(status_code=404, detail="Price Group not found")
    db.delete(db_price_group)
    db.commit()
    return {"ok": True}


# ---- Items ----
class ItemPriceInput(BaseModel):
    price_group_id: int = Field(..., validation_alias=AliasChoices('price_group_id', 'priceGroupId'))
    price: Decimal
    model_config = ConfigDict(populate_by_name=True, from_attributes=True)

    @field_validator("price", mode="before")
    @classmethod
    def clean_price(cls, v):
        if v is None or v == "":
            return Decimal('0')
        return Decimal(str(v))

class ItemCreateWithPrices(schemas.ItemCreate):
    prices: Optional[List[ItemPriceInput]] = None

class ItemUpdateWithPrices(schemas.ItemUpdate):
    prices: Optional[List[ItemPriceInput]] = None

def serialize_item(item: models.Item) -> Dict[str, Any]:
    prices = []
    if item.prices:
        for p in item.prices:
            p_val = float(p.price) if p.price is not None else 0.0
            prices.append({
                "id": p.id,
                "item_id": p.item_id,
                "itemId": p.item_id,
                "price_group_id": p.price_group_id,
                "priceGroupId": p.price_group_id,
                "price": p_val,
            })

    cost_val = float(item.cost_price) if item.cost_price is not None else 0.0
    sp1_val = float(item.sale_price_1) if item.sale_price_1 is not None else 0.0
    sp2_val = float(item.sale_price_2) if item.sale_price_2 is not None else 0.0
    sp3_val = float(item.sale_price_3) if item.sale_price_3 is not None else 0.0
    sp4_val = float(item.sale_price_4) if item.sale_price_4 is not None else 0.0
    stock_val = float(item.stock) if item.stock is not None else 0.0
    rate_val = float(item.primary_purchase_rate) if item.primary_purchase_rate is not None else 0.0
    exp_val = item.expiry_date.isoformat() if item.expiry_date else None

    return {
        "id": item.id,
        "name": item.name,
        "name_urdu": item.name_urdu or "",
        "nameUrdu": item.name_urdu or "",
        "barcode": item.barcode,
        "category_id": item.category_id,
        "categoryId": item.category_id,
        "manufacturer_id": item.manufacturer_id,
        "manufacturerId": item.manufacturer_id,
        "category_name": item.category_name,
        "categoryName": item.category_name,
        "manufacturer_name": item.manufacturer_name,
        "manufacturerName": item.manufacturer_name,
        "cost_price": cost_val,
        "costPrice": cost_val,
        "sale_price_1": sp1_val,
        "salePrice1": sp1_val,
        "sale_price_2": sp2_val,
        "salePrice2": sp2_val,
        "sale_price_3": sp3_val,
        "salePrice3": sp3_val,
        "sale_price_4": sp4_val,
        "salePrice4": sp4_val,
        "stock": stock_val,
        "primary_unit": item.primary_unit,
        "primaryUnit": item.primary_unit,
        "secondary_unit": item.secondary_unit,
        "secondaryUnit": item.secondary_unit,
        "primary_purchase_rate": rate_val,
        "primaryPurchaseRate": rate_val,
        "units_in_primary": item.units_in_primary or 1,
        "unitsInPrimary": item.units_in_primary or 1,
        "reorder_level": item.reorder_level or 0,
        "reorderLevel": item.reorder_level or 0,
        "expiry_date": exp_val,
        "expiryDate": exp_val,
        "is_active": item.is_active,
        "isActive": item.is_active,
        "prices": prices,
    }

def serialize_item_summary(item: models.Item) -> Dict[str, Any]:
    """Slim camelCase serializer for the paginated Items table (excludes unused prices and duplicate snake_case keys)."""
    return {
        "id": item.id,
        "name": item.name,
        "nameUrdu": item.name_urdu or "",
        "barcode": item.barcode,
        "categoryName": item.category_name,
        "manufacturerName": item.manufacturer_name,
        "costPrice": float(item.cost_price) if item.cost_price is not None else 0.0,
        "primaryPurchaseRate": float(item.primary_purchase_rate) if item.primary_purchase_rate is not None else 0.0,
        "stock": float(item.stock) if item.stock is not None else 0.0,
        "primaryUnit": item.primary_unit,
        "secondaryUnit": item.secondary_unit,
        "unitsInPrimary": item.units_in_primary or 1,
        "reorderLevel": item.reorder_level or 0,
        "expiryDate": item.expiry_date.isoformat() if item.expiry_date else None,
    }


@router.get("/items")
def get_items(
    limit: Optional[int] = Query(None, ge=1, le=5000),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    query = (
        db.query(models.Item)
        .options(selectinload(models.Item.prices))
        .filter(models.Item.is_active == True)
        .order_by(models.Item.name)
    )
    if offset:
        query = query.offset(offset)
    if limit is not None:
        query = query.limit(limit)
    items = query.all()
    return [serialize_item(item) for item in items]


def _escape_like(value: str) -> str:
    """Escape SQL LIKE/ILIKE wildcard characters."""
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


@router.get("/items/paginated")
def get_items_paginated(
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    search: Optional[str] = Query(None),
    search_urdu: Optional[str] = Query(None),
    category: Optional[str] = Query(None),
    manufacturer: Optional[str] = Query(None),
    sort_by: str = Query("name"),
    sort_dir: str = Query("asc"),
    db: Session = Depends(get_db),
):
    base_query = db.query(models.Item).filter(models.Item.is_active == True)

    has_filters = False
    search_term = (search or "").strip()
    search_urdu_term = (search_urdu or "").strip()
    category_term = (category or "").strip()
    manufacturer_term = (manufacturer or "").strip()

    escaped_search = _escape_like(search_term) if search_term else ""
    escaped_search_urdu = _escape_like(search_urdu_term) if search_urdu_term else ""

    if search_term:
        has_filters = True
        like_pat = f"%{escaped_search}%"
        conditions = [
            models.Item.name.ilike(like_pat, escape="\\"),
            models.Item.name_urdu.ilike(like_pat, escape="\\"),
            models.Item.barcode.ilike(like_pat, escape="\\"),
        ]
        if search_urdu_term and search_urdu_term != search_term:
            conditions.append(
                models.Item.name_urdu.ilike(f"%{escaped_search_urdu}%", escape="\\")
            )
        base_query = base_query.filter(or_(*conditions))

    if category_term:
        has_filters = True
        base_query = base_query.filter(
            models.Item.category_name.ilike(f"%{_escape_like(category_term)}%", escape="\\")
        )

    if manufacturer_term:
        has_filters = True
        base_query = base_query.filter(
            models.Item.manufacturer_name.ilike(f"%{_escape_like(manufacturer_term)}%", escape="\\")
        )

    # Aggregate KPIs over the complete filtered inventory (single lightweight SQL query)
    agg = base_query.with_entities(
        func.count(models.Item.id),
        func.coalesce(func.sum(models.Item.stock), 0),
        func.coalesce(func.sum(models.Item.cost_price * models.Item.stock), 0),
    ).one()

    total_filtered = int(agg[0] or 0)
    total_quantity = float(agg[1] or 0)
    total_stock_cost = float(agg[2] or 0)

    if has_filters:
        total_active_items = int(
            db.query(func.count(models.Item.id))
            .filter(models.Item.is_active == True)
            .scalar()
            or 0
        )
    else:
        total_active_items = total_filtered

    sort_columns = {
        "name": models.Item.name,
        "barcode": models.Item.barcode,
        "category_name": models.Item.category_name,
        "manufacturer_name": models.Item.manufacturer_name,
        "cost_price": models.Item.cost_price,
        "primary_purchase_rate": models.Item.primary_purchase_rate,
        "stock": models.Item.stock,
        "stock_value": models.Item.cost_price * models.Item.stock,
        "reorder_level": models.Item.reorder_level,
    }
    sort_col = sort_columns.get(sort_by, models.Item.name)
    order_expr = desc(sort_col) if sort_dir.lower() == "desc" else asc(sort_col)

    order_clauses = []
    if search_term:
        search_lower = search_term.lower()
        prefix_pat = f"{escaped_search}%"

        exact_conditions = [
            func.lower(models.Item.name) == search_lower,
            func.lower(func.coalesce(models.Item.name_urdu, "")) == search_lower,
            func.lower(func.coalesce(models.Item.barcode, "")) == search_lower,
        ]
        prefix_conditions = [
            models.Item.name.ilike(prefix_pat, escape="\\"),
            models.Item.name_urdu.ilike(prefix_pat, escape="\\"),
            models.Item.barcode.ilike(prefix_pat, escape="\\"),
        ]
        if search_urdu_term and search_urdu_term != search_term:
            search_urdu_lower = search_urdu_term.lower()
            prefix_urdu_pat = f"{escaped_search_urdu}%"
            exact_conditions.append(
                func.lower(func.coalesce(models.Item.name_urdu, "")) == search_urdu_lower
            )
            prefix_conditions.append(
                models.Item.name_urdu.ilike(prefix_urdu_pat, escape="\\")
            )

        relevance_rank = case(
            (or_(*exact_conditions), 0),
            (or_(*prefix_conditions), 1),
            else_=2,
        )
        order_clauses.append(asc(relevance_rank))

    order_clauses.extend([order_expr, asc(models.Item.id)])

    total_pages = max(1, (total_filtered + page_size - 1) // page_size)
    safe_page = min(page, total_pages)
    offset = (safe_page - 1) * page_size

    items = (
        base_query
        .order_by(*order_clauses)
        .offset(offset)
        .limit(page_size)
        .all()
    )

    return {
        "items": [serialize_item_summary(item) for item in items],
        "pagination": {
            "page": safe_page,
            "pageSize": page_size,
            "total": total_filtered,
            "totalPages": total_pages,
        },
        "summary": {
            "totalActiveItems": total_active_items,
            "totalItems": total_filtered,
            "totalQuantity": total_quantity,
            "totalStockCost": total_stock_cost,
        },
    }


@router.get("/items/{item_id}")
def get_item(item_id: int, db: Session = Depends(get_db)):
    db_item = (
        db.query(models.Item)
        .options(selectinload(models.Item.prices))
        .filter(models.Item.id == item_id)
        .first()
    )
    if not db_item:
        raise HTTPException(status_code=404, detail="Item not found")
    return serialize_item(db_item)

@router.post("/items", status_code=201)
def create_item(item_data: ItemCreateWithPrices, db: Session = Depends(get_db)):
    item_dict = item_data.model_dump(exclude={"prices"})
    
    # Simple name normalization as in original code
    if "name" in item_dict and item_dict["name"]:
        item_dict["name"] = " ".join(item_dict["name"].split())
        
    db_item = models.Item(**item_dict)
    
    try:
        db.add(db_item)
        db.flush()
        if item_data.prices:
            for p in item_data.prices:
                db_price = models.ItemPrice(
                    item_id=db_item.id,
                    price_group_id=p.price_group_id,
                    price=p.price
                )
                db.add(db_price)
        db.commit()
        db.refresh(db_item)
    except IntegrityError as e:
        db.rollback()
        err_msg = str(e.orig).lower() if hasattr(e, 'orig') else str(e).lower()
        if "barcode" in err_msg:
            raise HTTPException(status_code=409, detail="An entry with this barcode already exists.")
        raise HTTPException(status_code=409, detail="An entry with this name already exists. Please use a unique name.")

    return serialize_item(db_item)

@router.put("/items/{item_id}")
def update_item(item_id: int, item_data: ItemUpdateWithPrices, db: Session = Depends(get_db)):
    from backend.services.financial_service import d2
    db_item = db.query(models.Item).filter(models.Item.id == item_id).with_for_update().first()
    if not db_item:
        raise HTTPException(status_code=404, detail="Item not found")

    old_stock = d2(db_item.stock)
    item_dict = item_data.model_dump(exclude_unset=True, exclude={"prices"})
    if "name" in item_dict and item_dict["name"]:
        item_dict["name"] = " ".join(item_dict["name"].split())

    for k, v in item_dict.items():
        setattr(db_item, k, v)

    new_stock = d2(db_item.stock)
    if new_stock != old_stock:
        db.add(models.InventoryMovement(
            item_id=db_item.id,
            quantity_delta=new_stock - old_stock,
            stock_before=old_stock,
            stock_after=new_stock,
            movement_type="MANUAL_ADJUST",
            reference_type="item",
            reference_id=db_item.id,
        ))

    if item_data.prices is not None:
        db.query(models.ItemPrice).filter(models.ItemPrice.item_id == item_id).delete()
        for p in item_data.prices:
            db_price = models.ItemPrice(
                item_id=item_id,
                price_group_id=p.price_group_id,
                price=p.price
            )
            db.add(db_price)

    try:
        db.commit()
    except IntegrityError as e:
        db.rollback()
        err_msg = str(e.orig).lower() if hasattr(e, 'orig') else str(e).lower()
        if "barcode" in err_msg:
            raise HTTPException(status_code=409, detail="An entry with this barcode already exists.")
        raise HTTPException(status_code=409, detail="An entry with this name already exists. Please use a unique name.")

    db.refresh(db_item)
    return serialize_item(db_item)

@router.delete("/items/{item_id}", dependencies=[Depends(require_admin)])
def delete_item(item_id: int, request: Request = None, db: Session = Depends(get_db)):
    from backend.services.financial_service import d2, record_inventory_movement

    acting_user = get_current_user(request, db) if request else None
    db_item = (
        db.query(models.Item)
        .filter(models.Item.id == item_id)
        .with_for_update()
        .first()
    )
    if not db_item:
        raise HTTPException(status_code=404, detail="Item not found")
    if not db_item.is_active:
        raise HTTPException(status_code=409, detail="Item has already been deleted")

    prev_state = serialize_item(db_item)
    removed_stock = d2(db_item.stock)
    cost_price = d2(db_item.cost_price)
    financial_impact = cost_price * removed_stock

    try:
        db_item.is_active = False

        if removed_stock != Decimal("0.00"):
            record_inventory_movement(
                db=db,
                item=db_item,
                quantity_delta=-removed_stock,
                movement_type="ITEM_DELETED",
                reference_type="item",
                reference_id=db_item.id,
                user_id=acting_user.id if acting_user else None,
                notes=f"Stock cleared on item deletion (removed {removed_stock})",
            )
        else:
            db_item.stock = Decimal("0.00")

        record_audit_log(
            db=db,
            operation_type="DELETE",
            record_type="item",
            record_id=item_id,
            acting_user=acting_user,
            previous_state={**prev_state, "removed_stock": float(removed_stock)},
            financial_impact=financial_impact,
            outcome="SUCCESS",
            reason=f"Admin deleted inventory item '{db_item.name}' (removed stock: {removed_stock}); historical records preserved",
            client_ip=request.client.host if request and request.client else None,
        )
        db.commit()
    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise HTTPException(status_code=500, detail="Failed to delete item due to a database error")

    return {
        "ok": True,
        "message": "Item deleted successfully",
        "id": item_id,
        "removed_stock": float(removed_stock),
    }
