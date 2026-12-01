"""
Centralized Financial, Locking, Idempotency & Inventory Ledger Service
=====================================================================
Provides exact Decimal arithmetic (ROUND_HALF_UP), deterministic row-level
locking (avoiding AB-BA deadlocks), bank account validation, immutable
inventory movement logging, and database-backed idempotency keys.
"""
import hashlib
import json
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Optional, Tuple
from fastapi import HTTPException, Request
from sqlalchemy.orm import Session

from ..models import (
    BankAccount,
    CashBalance,
    IdempotencyKey,
    InventoryMovement,
    Item,
)

QUANT = Decimal("0.01")


def d2(value: Any) -> Decimal:
    """Converts a numeric value safely to a 2-decimal-place Decimal."""
    if value is None:
        return Decimal("0.00")
    if isinstance(value, Decimal):
        return value.quantize(QUANT, rounding=ROUND_HALF_UP)
    return Decimal(str(value)).quantize(QUANT, rounding=ROUND_HALF_UP)


def validate_non_negative(value: Any, field_name: str) -> Decimal:
    val = d2(value)
    if val < Decimal("0.00"):
        raise HTTPException(status_code=400, detail=f"{field_name} cannot be negative.")
    return val


def validate_positive(value: Any, field_name: str) -> Decimal:
    val = d2(value)
    if val <= Decimal("0.00"):
        raise HTTPException(status_code=400, detail=f"{field_name} must be greater than zero.")
    return val


def lock_cash_balance(db: Session) -> CashBalance:
    """Locks and returns the singleton CashBalance row."""
    cash = db.query(CashBalance).with_for_update().first()
    if not cash:
        cash = CashBalance(balance=Decimal("0.00"))
        db.add(cash)
        db.flush()
    return cash


def lock_bank_account(db: Session, bank_account_id: Optional[int], required: bool = False) -> Optional[BankAccount]:
    """Validates and row-locks a BankAccount; raises 400/404 if invalid or missing."""
    if bank_account_id is None:
        if required:
            raise HTTPException(status_code=400, detail="A valid bank_account_id is required for bank payments.")
        return None
    bank = db.query(BankAccount).filter(BankAccount.id == bank_account_id).with_for_update().first()
    if not bank:
        raise HTTPException(status_code=404, detail=f"Bank account #{bank_account_id} not found.")
    return bank


def lock_bank_pair_ordered(db: Session, id_a: int, id_b: int) -> Tuple[BankAccount, BankAccount]:
    """Locks two BankAccounts in ascending ID order to prevent AB-BA deadlocks."""
    if id_a == id_b:
        raise HTTPException(status_code=400, detail="Source and destination bank accounts must differ.")
    first_id, second_id = (id_a, id_b) if id_a < id_b else (id_b, id_a)
    first = db.query(BankAccount).filter(BankAccount.id == first_id).with_for_update().first()
    second = db.query(BankAccount).filter(BankAccount.id == second_id).with_for_update().first()
    if not first or not second:
        raise HTTPException(status_code=404, detail="One or both bank accounts were not found.")
    return (first, second) if id_a < id_b else (second, first)


def record_inventory_movement(
    db: Session,
    item: Item,
    quantity_delta: Decimal,
    movement_type: str,
    reference_type: Optional[str] = None,
    reference_id: Optional[int] = None,
    user_id: Optional[int] = None,
    notes: Optional[str] = None,
) -> InventoryMovement:
    """Updates item.stock (allowing negative stock on sales per business rules) and logs an immutable movement."""
    before = d2(item.stock)
    delta = d2(quantity_delta)
    after = (before + delta).quantize(QUANT, rounding=ROUND_HALF_UP)
    item.stock = after
    mov = InventoryMovement(
        item_id=item.id,
        quantity_delta=delta,
        stock_before=before,
        stock_after=after,
        movement_type=movement_type,
        reference_type=reference_type,
        reference_id=reference_id,
        created_by=user_id,
        notes=notes,
    )
    db.add(mov)
    return mov


def check_idempotency(
    db: Session,
    request: Optional[Request],
    user_id: Optional[int],
    endpoint: str,
    payload_obj: Any,
) -> Tuple[Optional[str], Optional[str], Optional[Any]]:
    """
    Checks if an `Idempotency-Key` header was already processed.
    Returns (idem_key, req_hash, cached_response_or_None).
    """
    if request is None:
        return None, None, None
    idem_key = (request.headers.get("Idempotency-Key") or "").strip()
    if not idem_key:
        return None, None, None
    if len(idem_key) > 128:
        raise HTTPException(status_code=400, detail="Idempotency-Key exceeds 128 characters.")

    canonical = json.dumps(payload_obj, sort_keys=True, default=str)
    req_hash = hashlib.sha256(canonical.encode("utf-8")).hexdigest()

    existing = (
        db.query(IdempotencyKey)
        .filter(
            IdempotencyKey.key == idem_key,
            IdempotencyKey.user_id == user_id,
            IdempotencyKey.endpoint == endpoint,
        )
        .first()
    )
    if existing:
        if existing.request_hash != req_hash:
            raise HTTPException(
                status_code=409,
                detail="Idempotency-Key was already used with a different request payload.",
            )
        return idem_key, req_hash, json.loads(existing.response_body)
    return idem_key, req_hash, None


def save_idempotency(
    db: Session,
    idem_key: Optional[str],
    req_hash: Optional[str],
    user_id: Optional[int],
    endpoint: str,
    status_code: int,
    response_obj: Any,
) -> None:
    if not idem_key or not req_hash:
        return
    rec = IdempotencyKey(
        key=idem_key,
        user_id=user_id,
        endpoint=endpoint,
        request_hash=req_hash,
        status_code=status_code,
        response_body=json.dumps(response_obj, default=str),
    )
    db.add(rec)
