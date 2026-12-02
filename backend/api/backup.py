"""
Backup & Restore API Endpoints
==============================
Provides manual full and granular custom archive exports in compressed .zip format,
as well as comprehensive database restoration with pre-restoration validation,
pre-restoration safety backups, server-enforced maintenance mode, atomic table replacement,
and post-restoration verification.
"""

import io
import os
import csv
import json
import zipfile
from datetime import datetime, date
from typing import List, Optional, Dict, Any
from pydantic import BaseModel, Field
from fastapi import APIRouter, Depends, HTTPException, Query, Response, UploadFile, File, status
from fastapi.responses import StreamingResponse, FileResponse
from sqlalchemy.orm import Session
from sqlalchemy import text, desc

from backend.database import get_db
from backend import models
from backend.api.auth import require_current_user, require_admin
from backend.services.backup_restore_service import (
    generate_complete_backup_archive,
    validate_backup_archive,
    execute_database_restoration,
    get_restore_operation_status,
    check_maintenance_mode,
    get_file_audit_logs,
    AUDIT_LOG_FILE,
    RESTORE_LOG_FILE,
    BACKUP_STORAGE_DIR,
    SAFETY_BACKUP_DIR,
    TABLE_DEPENDENCY_ORDER,
)

router = APIRouter(prefix="/backup", tags=["Backup & Restore"])

# All available modules for custom selection
AVAILABLE_ENTITIES = [
    {"key": "sales", "label": "Sales & Invoices", "description": "Sales tickets, line items, returns & held carts"},
    {"key": "purchases", "label": "Purchases & Inward Goods", "description": "Vendor purchase bills, line items & purchase returns"},
    {"key": "order_sheets", "label": "Order Sheets & Quotations", "description": "Customer order sheets, booking items & pending production slips"},
    {"key": "inventory", "label": "Items & Product Catalog", "description": "Master products, categories, manufacturers, pricing groups & barcodes"},
    {"key": "customers", "label": "Customers Directory", "description": "Customer profiles, contacts, pending receivables & ledger info"},
    {"key": "vendors", "label": "Vendors & Suppliers", "description": "Vendor profiles, distributor details & pending payables"},
    {"key": "expenses", "label": "Expense Records", "description": "Operational overhead, utilities, category breakdowns & payment modes"},
    {"key": "finance", "label": "Banking & Cashbook", "description": "Bank accounts, funds transfers, journal entries & daily closing summaries"},
    {"key": "employees", "label": "Staff & Payroll", "description": "Employee directory, salary disbursements, attendance logs & ledger"},
    {"key": "users_roles", "label": "Users & Access Control", "description": "Operator user accounts, roles, security permissions & audit logs"},
    {"key": "settings", "label": "Settings & Reminders", "description": "Company configuration, thermal printer layout, reminders & phone book"},
]

def parse_datetime_param(val: Optional[str], end_of_day: bool = False) -> Optional[datetime]:
    """Parse ISO or date strings into datetime objects for SQLAlchemy filtering."""
    if not val:
        return None
    val = val.strip()
    try:
        if "T" in val:
            return datetime.fromisoformat(val)
        if " " in val:
            return datetime.strptime(val, "%Y-%m-%d %H:%M:%S")
        d = datetime.strptime(val, "%Y-%m-%d")
        if end_of_day:
            return d.replace(hour=23, minute=59, second=59, microsecond=999999)
        return d.replace(hour=0, minute=0, second=0, microsecond=0)
    except Exception:
        return None

class CustomBackupRequest(BaseModel):
    entities: List[str]
    startDate: Optional[str] = None
    endDate: Optional[str] = None

class RestoreRequest(BaseModel):
    validationToken: str = Field(..., description="Secure token from pre-validation")
    adminPassword: str = Field(..., description="Administrator password for re-authentication")
    confirmationPhrase: str = Field(..., description="Must exactly match 'RESTORE DATABASE'")

# -----------------------------------------------------------------------------
# 1. SYSTEM METADATA & MAINTENANCE STATUS
# -----------------------------------------------------------------------------
@router.get("/info", dependencies=[Depends(require_admin)])
def get_backup_info(db: Session = Depends(get_db)):
    """Returns entity counts, system versions, and metadata to populate interface."""
    counts = {
        "sales": db.query(models.Sale).count(),
        "purchases": db.query(models.Purchase).count(),
        "order_sheets": db.query(models.OrderSheet).count(),
        "inventory": db.query(models.Item).count(),
        "customers": db.query(models.Customer).count(),
        "vendors": db.query(models.Vendor).count(),
        "expenses": db.query(models.Expense).count(),
        "finance": db.query(models.BankAccount).count() + db.query(models.FinancialTransaction).count(),
        "employees": db.query(models.Employee).count(),
        "users_roles": db.query(models.AuthUser).count() + db.query(models.AuthRole).count(),
        "settings": db.query(models.CompanySetting).count() + db.query(models.Reminder).count() + db.query(models.PhoneBookEntry).count(),
    }
    
    total_records = sum(counts.values())
    is_maint, op_id = check_maintenance_mode(db)

    return {
        "availableEntities": AVAILABLE_ENTITIES,
        "counts": counts,
        "totalRecords": total_records,
        "serverTime": datetime.now().isoformat(),
        "databaseEngine": "PostgreSQL",
        "appVersion": "1.0.0",
        "schemaVersion": "2026.11",
        "totalTables": len(TABLE_DEPENDENCY_ORDER),
        "maintenanceMode": {
            "isActive": is_maint,
            "operationId": op_id
        }
    }

@router.get("/maintenance-status")
def get_maintenance_status(db: Session = Depends(get_db)):
    """Returns the current state of system maintenance mode."""
    is_maint, op_id = check_maintenance_mode(db)
    return {
        "isMaintenanceActive": is_maint,
        "operationId": op_id,
        "message": "Database restoration is currently in progress. Please wait until maintenance is completed before continuing POS operations." if is_maint else "System operational"
    }

# -----------------------------------------------------------------------------
# 2. CREATE BACKUPS (FULL & CUSTOM)
# -----------------------------------------------------------------------------
@router.post("/full", dependencies=[Depends(require_admin)])
def download_full_backup(
    current_user: models.AuthUser = Depends(require_admin),
    db: Session = Depends(get_db)
):
    """Generates an instant, complete archive of all system records up to current timestamp."""
    buffer, meta = generate_complete_backup_archive(
        db,
        backup_type="full",
        created_by=current_user.id,
        created_by_username=current_user.username,
        save_to_disk=False
    )
    
    return Response(
        content=buffer.getvalue(),
        media_type="application/zip",
        headers={
            "Content-Disposition": f'attachment; filename="{meta["filename"]}"',
            "Access-Control-Expose-Headers": "Content-Disposition"
        }
    )

@router.post("/custom", dependencies=[Depends(require_admin)])
def download_custom_backup(
    req: CustomBackupRequest,
    current_user: models.AuthUser = Depends(require_admin),
    db: Session = Depends(get_db)
):
    """Generates a filtered archive containing selected modules."""
    if not req.entities:
        raise HTTPException(status_code=400, detail="Please select at least one data entity to export.")

    start_dt = parse_datetime_param(req.startDate)
    end_dt = parse_datetime_param(req.endDate, end_of_day=True)

    if start_dt and end_dt and start_dt > end_dt:
        raise HTTPException(status_code=400, detail="Start date and time cannot be greater than end date and time.")

    buffer, meta = generate_complete_backup_archive(
        db,
        backup_type="custom",
        entities=req.entities,
        created_by=current_user.id,
        created_by_username=current_user.username,
        save_to_disk=False
    )

    return Response(
        content=buffer.getvalue(),
        media_type="application/zip",
        headers={
            "Content-Disposition": f'attachment; filename="{meta["filename"]}"',
            "Access-Control-Expose-Headers": "Content-Disposition"
        }
    )

# -----------------------------------------------------------------------------
# 3. RESTORE: VALIDATION, EXECUTION, AND STATUS
# -----------------------------------------------------------------------------
@router.post("/validate", dependencies=[Depends(require_admin)])
async def validate_backup_upload(file: UploadFile = File(...)):
    """
    Receives an uploaded ZIP file and executes security, schema, and data validation
    without altering any database records. Returns validation preview and token.
    """
    if not file.filename.lower().endswith(".zip"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported file format: File must be a .zip backup archive."
        )

    from backend.services.backup_restore_service import MAX_BACKUP_UPLOAD_SIZE
    chunks = []
    total_size = 0
    while True:
        chunk = await file.read(1024 * 1024)
        if not chunk:
            break
        total_size += len(chunk)
        if total_size > MAX_BACKUP_UPLOAD_SIZE:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail="Backup archive exceeds maximum allowed upload size."
            )
        chunks.append(chunk)
    file_bytes = b"".join(chunks)
    val_result = validate_backup_archive(file_bytes, file.filename)
    return val_result.to_dict()

@router.post("/restore")
def restore_database(
    req: RestoreRequest,
    current_user: models.AuthUser = Depends(require_admin),
    db: Session = Depends(get_db)
):
    """
    Executes atomic full database restoration after admin re-authentication
    and typed confirmation. Generates safety backup before executing replacement.
    """
    result = execute_database_restoration(
        db=db,
        validation_token=req.validationToken,
        admin_password=req.adminPassword,
        confirmation_phrase=req.confirmationPhrase,
        current_user=current_user
    )
    return result

@router.get("/restore/status/{operation_id}", dependencies=[Depends(require_admin)])
def check_restore_status(operation_id: str):
    """Polls real-time progress of active or completed restoration operation."""
    op_status = get_restore_operation_status(operation_id)
    if not op_status:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Operation ID not found."
        )
    return op_status

# -----------------------------------------------------------------------------
# 4. HISTORY & AUDIT LOGS
# -----------------------------------------------------------------------------
@router.get("/history", dependencies=[Depends(require_admin)])
def get_backup_history(
    search: Optional[str] = Query(None),
    startDate: Optional[str] = Query(None),
    endDate: Optional[str] = Query(None),
    page: int = Query(1, ge=1),
    limit: int = Query(10, ge=1, le=100),
    db: Session = Depends(get_db)
):
    """Returns paginated history of generated backups."""
    query = db.query(models.BackupHistory)

    if search:
        s = f"%{search.strip()}%"
        query = query.filter(
            (models.BackupHistory.filename.ilike(s)) |
            (models.BackupHistory.backup_id.ilike(s)) |
            (models.BackupHistory.backup_type.ilike(s))
        )
    if startDate:
        s_dt = parse_datetime_param(startDate)
        if s_dt:
            query = query.filter(models.BackupHistory.created_at >= s_dt)
    if endDate:
        e_dt = parse_datetime_param(endDate, end_of_day=True)
        if e_dt:
            query = query.filter(models.BackupHistory.created_at <= e_dt)

    total = query.count()
    items = query.order_by(desc(models.BackupHistory.created_at)).offset((page - 1) * limit).limit(limit).all()

    # Re-sync from file audit log if DB was recently replaced
    if total == 0:
        file_entries = get_file_audit_logs(AUDIT_LOG_FILE)
        if file_entries:
            total = len(file_entries)
            # Take slice
            start_idx = (page - 1) * limit
            items = file_entries[start_idx:start_idx + limit]

    return {
        "items": [
            {
                "id": getattr(item, "id", idx),
                "backupId": getattr(item, "backup_id", item.get("backup_id") if isinstance(item, dict) else ""),
                "filename": getattr(item, "filename", item.get("filename") if isinstance(item, dict) else ""),
                "backupType": getattr(item, "backup_type", item.get("backup_type") if isinstance(item, dict) else "full"),
                "fileSize": getattr(item, "file_size", item.get("file_size") if isinstance(item, dict) else 0),
                "totalTables": getattr(item, "total_tables", item.get("total_tables") if isinstance(item, dict) else 0),
                "totalRecords": getattr(item, "total_records", item.get("total_records") if isinstance(item, dict) else 0),
                "status": getattr(item, "status", item.get("status") if isinstance(item, dict) else "completed"),
                "hasLocalFile": bool(getattr(item, "storage_path", item.get("storage_path") if isinstance(item, dict) else None) and os.path.exists(getattr(item, "storage_path", item.get("storage_path") if isinstance(item, dict) else ""))),
                "createdBy": getattr(item, "created_by_username", item.get("created_by_username") if isinstance(item, dict) else "admin"),
                "createdAt": getattr(item, "created_at", item.get("created_at") if isinstance(item, dict) else None).isoformat() if hasattr(getattr(item, "created_at", None), "isoformat") else str(getattr(item, "created_at", item.get("created_at") if isinstance(item, dict) else ""))
            }
            for idx, item in enumerate(items)
        ],
        "total": total,
        "page": page,
        "limit": limit
    }

@router.get("/restore/history", dependencies=[Depends(require_admin)])
def get_restoration_history(
    search: Optional[str] = Query(None),
    startDate: Optional[str] = Query(None),
    endDate: Optional[str] = Query(None),
    page: int = Query(1, ge=1),
    limit: int = Query(10, ge=1, le=100),
    db: Session = Depends(get_db)
):
    """Returns paginated history of restoration operations."""
    query = db.query(models.RestorationHistory)

    if search:
        s = f"%{search.strip()}%"
        query = query.filter(
            (models.RestorationHistory.filename.ilike(s)) |
            (models.RestorationHistory.restoration_id.ilike(s))
        )
    if startDate:
        s_dt = parse_datetime_param(startDate)
        if s_dt:
            query = query.filter(models.RestorationHistory.created_at >= s_dt)
    if endDate:
        e_dt = parse_datetime_param(endDate, end_of_day=True)
        if e_dt:
            query = query.filter(models.RestorationHistory.created_at <= e_dt)

    total = query.count()
    items = query.order_by(desc(models.RestorationHistory.created_at)).offset((page - 1) * limit).limit(limit).all()

    # Re-sync from file audit log if DB was replaced
    if total == 0:
        file_entries = get_file_audit_logs(RESTORE_LOG_FILE)
        if file_entries:
            total = len(file_entries)
            start_idx = (page - 1) * limit
            items = file_entries[start_idx:start_idx + limit]

    return {
        "items": [
            {
                "id": getattr(item, "id", idx),
                "restorationId": getattr(item, "restoration_id", item.get("restoration_id") if isinstance(item, dict) else ""),
                "filename": getattr(item, "filename", item.get("filename") if isinstance(item, dict) else ""),
                "backupType": getattr(item, "backup_type", item.get("backup_type") if isinstance(item, dict) else "full"),
                "backupCreatedAt": getattr(item, "backup_created_at", item.get("backup_created_at") if isinstance(item, dict) else None).isoformat() if hasattr(getattr(item, "backup_created_at", None), "isoformat") else str(getattr(item, "backup_created_at", item.get("backup_created_at") if isinstance(item, dict) else "")),
                "safetyBackupRef": getattr(item, "safety_backup_ref", item.get("safety_backup_ref") if isinstance(item, dict) else None),
                "restoredTables": getattr(item, "restored_tables", item.get("restored_tables") if isinstance(item, dict) else 0),
                "restoredRecords": getattr(item, "restored_records", item.get("restored_records") if isinstance(item, dict) else 0),
                "durationSeconds": getattr(item, "duration_seconds", item.get("duration_seconds") if isinstance(item, dict) else 0.0),
                "status": getattr(item, "status", item.get("status") if isinstance(item, dict) else "completed"),
                "verificationSummary": getattr(item, "verification_summary", item.get("verification_summary") if isinstance(item, dict) else None),
                "failureReason": getattr(item, "failure_reason", item.get("failure_reason") if isinstance(item, dict) else None),
                "initiatedBy": getattr(item, "initiated_by_username", item.get("initiated_by_username") if isinstance(item, dict) else "admin"),
                "createdAt": getattr(item, "created_at", item.get("created_at") if isinstance(item, dict) else None).isoformat() if hasattr(getattr(item, "created_at", None), "isoformat") else str(getattr(item, "created_at", item.get("created_at") if isinstance(item, dict) else ""))
            }
            for idx, item in enumerate(items)
        ],
        "total": total,
        "page": page,
        "limit": limit
    }

@router.get("/download/{backup_id}", dependencies=[Depends(require_admin)])
def download_retained_backup(backup_id: str, db: Session = Depends(get_db)):
    """Downloads a server-retained backup or safety backup archive."""
    hist = db.query(models.BackupHistory).filter(models.BackupHistory.backup_id == backup_id).first()
    if not hist or not hist.storage_path or not os.path.exists(hist.storage_path):
        raise HTTPException(status_code=404, detail="Requested backup file is not stored or available on server.")

    return FileResponse(
        path=hist.storage_path,
        media_type="application/zip",
        filename=hist.filename,
        headers={"Content-Disposition": f'attachment; filename="{hist.filename}"'}
    )
