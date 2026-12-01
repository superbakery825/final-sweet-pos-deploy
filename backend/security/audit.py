"""
Sensitive Deletion & Cancellation Audit Logging Service
=========================================================
Records tamper-evident audit records for sensitive master record deletions,
deactivations, and transaction cancellations across customers, vendors, items,
sales, purchases, returns, payments, bank accounts, and user accounts.

Integrates with PostgreSQL and preserves historical accountability:
- Foreign keys avoid cascading deletion: audit records remain preserved if user or entity is deleted.
- Sanitized before-and-after snapshots (no sensitive credentials/passwords).
- Coordinates atomically within the same database transaction as the business operation.
"""

import json
from datetime import datetime
from decimal import Decimal
from typing import Optional, Dict, Any, Union
from sqlalchemy.orm import Session
from ..models import AuditLog, AuthUser

def serialize_audit_snapshot(obj: Any) -> Optional[Dict[str, Any]]:
    """Sanitizes and serializes entity snapshot to JSON-safe dictionary."""
    if obj is None:
        return None
    if isinstance(obj, dict):
        clean = {}
        for k, v in obj.items():
            if k.lower() in ("password", "password_hash", "token", "secret"):
                continue
            if isinstance(v, Decimal):
                clean[k] = float(v)
            elif isinstance(v, (datetime, )):
                clean[k] = v.isoformat()
            else:
                clean[k] = v
        return clean

    # ORM object
    clean = {}
    for col in getattr(obj, "__table__", []).columns if hasattr(obj, "__table__") else []:
        k = col.name
        if k.lower() in ("password", "password_hash", "token", "secret"):
            continue
        v = getattr(obj, k, None)
        if isinstance(v, Decimal):
            clean[k] = float(v)
        elif isinstance(v, (datetime, )):
            clean[k] = v.isoformat()
        else:
            clean[k] = v
    return clean

def record_audit_log(
    db: Session,
    operation_type: str,            # 'DELETE', 'DEACTIVATE', 'CANCEL', 'REVERSE'
    record_type: str,               # 'customer', 'vendor', 'item', 'sale', 'purchase', 'payment', etc.
    record_id: int,
    acting_user: Optional[AuthUser] = None,
    previous_state: Optional[Any] = None,
    financial_impact: Optional[Union[Decimal, float]] = None,
    outcome: str = "SUCCESS",       # 'SUCCESS', 'REJECTED', 'FAILED'
    reason: Optional[str] = None,
    client_ip: Optional[str] = None
) -> AuditLog:
    """
    Creates and adds an AuditLog entry into the database session.
    Must be committed with the surrounding transaction.
    """
    snapshot = serialize_audit_snapshot(previous_state) if previous_state is not None else None
    user_id = acting_user.id if acting_user else None
    username = acting_user.username if acting_user else "system"

    log_entry = AuditLog(
        operation_type=operation_type,
        record_type=record_type,
        record_id=record_id,
        user_id=user_id,
        username=username,
        financial_impact=Decimal(str(financial_impact)) if financial_impact is not None else None,
        previous_values=json.dumps(snapshot) if snapshot else None,
        outcome=outcome,
        reason=reason,
        client_ip=client_ip
    )
    db.add(log_entry)
    return log_entry
