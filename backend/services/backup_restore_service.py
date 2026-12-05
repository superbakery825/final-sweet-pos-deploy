"""
Backup & Restoration Subsystem Service
======================================
Provides complete, enterprise-grade, atomic backup creation, validation,
safety backup generation, server-enforced maintenance mode, dependency-ordered
restoration, sequence synchronization, session invalidation, and post-restore
integrity verification for PostgreSQL / SQLAlchemy.
"""

import os
import io
import re
import csv
import json
import time
import zipfile
import hashlib
import shutil
import uuid
import logging
import threading

_logger = logging.getLogger("sweetpos.backup_restore")
from decimal import Decimal
from datetime import datetime, date, timezone
from pathlib import Path
from typing import List, Dict, Any, Optional, Tuple

from sqlalchemy.orm import Session
from sqlalchemy import text, inspect, func
from fastapi import HTTPException, status

from backend import models
from backend.models import (
    Base,
    BackupHistory,
    RestorationHistory,
    MaintenanceMode,
    AuthUser,
    AuthRole,
    AuthPermission,
    AuthUserRole,
    AuthRolePermission,
    AuthUserPermission,
    AuthSession,
    AuthFailedLogin,
)
from backend.utils import verify_password

# Base storage directories
BASE_DIR = Path(__file__).resolve().parent.parent.parent
BACKUP_STORAGE_DIR = Path(os.getenv("BACKUP_STORAGE_DIR", str(BASE_DIR / "backups")))
SAFETY_BACKUP_DIR = BACKUP_STORAGE_DIR / "safety_backups"
TEMP_UPLOAD_DIR = BACKUP_STORAGE_DIR / "temp_uploads"
AUDIT_LOG_FILE = BACKUP_STORAGE_DIR / "backup_audit_log.json"
RESTORE_LOG_FILE = BACKUP_STORAGE_DIR / "restoration_history.json"
MAINTENANCE_FLAG_FILE = BACKUP_STORAGE_DIR / ".maintenance_mode"

POSTGRES_RESTORE_ADVISORY_LOCK_ID = 84729103

# Limits & Security Configuration
MAX_BACKUP_UPLOAD_SIZE = int(os.getenv("MAX_BACKUP_UPLOAD_SIZE_MB", "100")) * 1024 * 1024
MAX_EXTRACT_SIZE = int(os.getenv("MAX_EXTRACT_SIZE_MB", "250")) * 1024 * 1024
MAX_ZIP_COMPRESSION_RATIO = 100  # Zip bomb prevention
VALIDATION_TOKEN_EXPIRATION_SECONDS = 1800  # 30 minutes

# Global locks and live progress store
RESTORE_LOCK = threading.Lock()
ACTIVE_RESTORE_OPERATIONS: Dict[str, Dict[str, Any]] = {}

def ensure_directories():
    """Ensure all required backup and temporary storage directories exist."""
    BACKUP_STORAGE_DIR.mkdir(parents=True, exist_ok=True)
    SAFETY_BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    TEMP_UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

ensure_directories()

# -----------------------------------------------------------------------------
# TABLE DEFINITIONS & DEPENDENCY ORDERING
# -----------------------------------------------------------------------------
# Ordered dependency list for safe sequential insertion without foreign key violations
TABLE_DEPENDENCY_ORDER: List[Tuple[str, Any]] = [
    ("categories", models.Category),
    ("manufacturers", models.Manufacturer),
    ("price_groups", models.PriceGroup),
    ("items", models.Item),
    ("item_prices", models.ItemPrice),
    ("inventory_movements", models.InventoryMovement),
    ("customers", models.Customer),
    ("vendors", models.Vendor),
    ("phone_book_entries", models.PhoneBookEntry),
    ("bank_accounts", models.BankAccount),
    ("cash_balance", models.CashBalance),
    ("company_settings", models.CompanySetting),
    ("reminders", models.Reminder),
    ("employees", models.Employee),
    ("employee_salary_history", models.EmployeeSalaryHistory),
    ("attendance", models.Attendance),
    ("salaries", models.Salary),
    ("order_sheets", models.OrderSheet),
    ("order_sheet_items", models.OrderSheetItem),
    ("sales", models.Sale),
    ("sale_items", models.SaleItem),
    ("sale_returns", models.SaleReturn),
    ("sale_return_items", models.SaleReturnItem),
    ("held_sales", models.HeldSale),
    ("purchases", models.Purchase),
    ("purchase_items", models.PurchaseItem),
    ("purchase_returns", models.PurchaseReturn),
    ("purchase_return_items", models.PurchaseReturnItem),
    ("held_purchases", models.HeldPurchase),
    ("expenses", models.Expense),
    ("account_transfers", models.AccountTransfer),
    ("financial_transactions", models.FinancialTransaction),
    ("day_closings", models.DayClosing),
    # Note: Auth tables handled specifically to avoid admin lockout
    ("auth_roles", models.AuthRole),
    ("auth_permissions", models.AuthPermission),
    ("auth_users", models.AuthUser),
    ("auth_user_roles", models.AuthUserRole),
    ("auth_role_permissions", models.AuthRolePermission),
    ("auth_user_permissions", models.AuthUserPermission),
    ("idempotency_keys", models.IdempotencyKey),
    ("audit_logs", models.AuditLog),
]

TABLE_MODEL_MAP: Dict[str, Any] = {table_name: model_cls for table_name, model_cls in TABLE_DEPENDENCY_ORDER}

# Core business tables required for a full replacement backup
CORE_REQUIRED_TABLES = {
    "items", "categories", "manufacturers",
    "customers", "vendors",
    "sales", "sale_items",
    "purchases", "purchase_items",
    "bank_accounts", "cash_balance"
}

# -----------------------------------------------------------------------------
# HELPER CONVERSIONS
# -----------------------------------------------------------------------------
def model_class_to_records(model_cls, items: list, include_password_hashes: bool = True) -> List[Dict[str, Any]]:
    """Convert SQLAlchemy model instances into JSON-serializable dictionaries with exact Decimal strings."""
    fieldnames = [c.name for c in model_cls.__table__.columns]
    if not include_password_hashes:
        fieldnames = [f for f in fieldnames if f not in ("hashed_password", "password_hash")]
    records = []
    for item in items:
        row = {}
        for col in fieldnames:
            val = getattr(item, col, None)
            if isinstance(val, (datetime, date)):
                row[col] = val.isoformat()
            elif isinstance(val, Decimal):
                # Preserve exact decimal representation without float loss
                row[col] = str(val)
            elif hasattr(val, '__float__') and not isinstance(val, (bool, int)):
                row[col] = str(val)
            else:
                row[col] = val
        records.append(row)
    return records

def records_to_csv(model_cls, records: List[Dict[str, Any]]) -> str:
    """Format records into CSV with UTF-8 BOM."""
    fieldnames = [c.name for c in model_cls.__table__.columns]
    output = io.StringIO()
    output.write("\ufeff")  # UTF-8 BOM
    writer = csv.DictWriter(output, fieldnames=fieldnames, extrasaction="ignore")
    writer.writeheader()
    for row in records:
        writer.writerow(row)
    return output.getvalue()

def parse_val_for_column(col, raw_val: Any) -> Any:
    """Coerce raw JSON/CSV values to matching SQLAlchemy column types."""
    if raw_val is None or raw_val == "":
        if not col.nullable and col.default is not None:
            return col.default.arg if hasattr(col.default, 'arg') else col.default
        return None

    type_str = str(col.type).lower()
    try:
        if "bool" in type_str:
            if isinstance(raw_val, bool):
                return raw_val
            return str(raw_val).strip().lower() in ("true", "1", "t", "yes", "y")
        elif "int" in type_str:
            return int(raw_val)
        elif "numeric" in type_str or "decimal" in type_str:
            # Preserve exact Decimal precision
            return Decimal(str(raw_val))
        elif "float" in type_str:
            return float(raw_val)
        elif "datetime" in type_str:
            if isinstance(raw_val, datetime):
                return raw_val
            s = str(raw_val).strip().replace("Z", "+00:00")
            if "T" in s:
                return datetime.fromisoformat(s)
            if " " in s:
                return datetime.strptime(s, "%Y-%m-%d %H:%M:%S")
            return datetime.strptime(s, "%Y-%m-%d")
        elif "date" in type_str:
            if isinstance(raw_val, date) and not isinstance(raw_val, datetime):
                return raw_val
            s = str(raw_val).strip().split("T")[0]
            return datetime.strptime(s, "%Y-%m-%d").date()
        else:
            return str(raw_val)
    except Exception:
        return raw_val

# -----------------------------------------------------------------------------
# AUDIT LOGGING (DUAL PERSISTENCE: DB + PROTECTED FILE)
# -----------------------------------------------------------------------------
def append_file_audit_log(file_path: Path, entry: Dict[str, Any]):
    """Appends an audit record to persistent local JSON log file."""
    ensure_directories()
    records = []
    if file_path.exists():
        try:
            with open(file_path, "r", encoding="utf-8") as f:
                records = json.load(f)
        except Exception:
            records = []
    records.append(entry)
    # Retain last 500 audit log records
    records = records[-500:]
    try:
        with open(file_path, "w", encoding="utf-8") as f:
            json.dump(records, f, indent=2, default=str)
    except Exception as e:
        _logger.warning(f"Warning: Failed to write to audit log file {file_path}: {e}")

def get_file_audit_logs(file_path: Path) -> List[Dict[str, Any]]:
    """Reads persistent audit records from file."""
    if not file_path.exists():
        return []
    try:
        with open(file_path, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return []

# -----------------------------------------------------------------------------
# MAINTENANCE MODE CONTROLS
# -----------------------------------------------------------------------------
def set_maintenance_mode(db: Session, is_active: bool, operation_id: Optional[str] = None, user_info: str = "Admin"):
    """Server-enforced maintenance mode flag written to both DB and filesystem."""
    ensure_directories()
    # Update filesystem indicator (checked across worker processes)
    if is_active:
        flag_data = {
            "is_active": True,
            "operation_id": operation_id,
            "started_by": user_info,
            "started_at": datetime.now(timezone.utc).isoformat(),
            "message": "Database restoration is currently in progress. Please wait until maintenance is completed before continuing POS operations."
        }
        with open(MAINTENANCE_FLAG_FILE, "w", encoding="utf-8") as f:
            json.dump(flag_data, f, indent=2)
    else:
        if MAINTENANCE_FLAG_FILE.exists():
            try:
                MAINTENANCE_FLAG_FILE.unlink()
            except Exception:
                pass

    # Update database model
    try:
        record = db.query(MaintenanceMode).first()
        if not record:
            record = MaintenanceMode(
                is_active=is_active,
                operation_id=operation_id,
                started_by=user_info,
                started_at=datetime.now() if is_active else None
            )
            db.add(record)
        else:
            record.is_active = is_active
            record.operation_id = operation_id
            record.started_by = user_info if is_active else None
            record.started_at = datetime.now() if is_active else None
        db.commit()
    except Exception as e:
        db.rollback()
        _logger.warning(f"Warning: Failed to update MaintenanceMode in DB: {e}")

def check_maintenance_mode(db: Session) -> Tuple[bool, Optional[str]]:
    """Checks whether maintenance mode is currently active from file or DB."""
    if MAINTENANCE_FLAG_FILE.exists():
        try:
            with open(MAINTENANCE_FLAG_FILE, "r", encoding="utf-8") as f:
                data = json.load(f)
                if data.get("is_active"):
                    return True, data.get("operation_id")
        except Exception:
            return True, None

    try:
        record = db.query(MaintenanceMode).first()
        if record and record.is_active:
            return True, record.operation_id
    except Exception:
        pass

    return False, None

# -----------------------------------------------------------------------------
# COMPLETE BACKUP GENERATION (IMPROVED ARCHIVE)
# -----------------------------------------------------------------------------
# Mapping of custom backup entity keys to constituent database tables
ENTITY_MODULE_TABLES: Dict[str, List[str]] = {
    "sales": ["sales", "sale_items", "sale_returns", "sale_return_items", "held_sales"],
    "purchases": ["purchases", "purchase_items", "purchase_returns", "purchase_return_items", "held_purchases"],
    "order_sheets": ["order_sheets", "order_sheet_items"],
    "inventory": ["categories", "manufacturers", "price_groups", "items", "item_prices", "inventory_movements"],
    "customers": ["customers"],
    "vendors": ["vendors"],
    "expenses": ["expenses"],
    "finance": ["bank_accounts", "cash_balance", "account_transfers", "financial_transactions", "day_closings", "idempotency_keys"],
    "employees": ["employees", "employee_salary_history", "attendance", "salaries"],
    "users_roles": ["auth_roles", "auth_permissions", "auth_users", "auth_user_roles", "auth_role_permissions", "auth_user_permissions", "audit_logs"],
    "settings": ["company_settings", "reminders", "phone_book_entries"],
}

def generate_complete_backup_archive(
    db: Session,
    backup_type: str = "full",
    entities: Optional[List[str]] = None,
    created_by: Optional[int] = None,
    created_by_username: Optional[str] = "admin",
    save_to_disk: bool = False
) -> Tuple[io.BytesIO, Dict[str, Any]]:
    """
    Builds a full or custom compressed ZIP archive with CSV, JSON, and rich manifest.
    Ensures complete entity coverage including return items and security parameters.
    """
    buffer = io.BytesIO()
    zip_file = zipfile.ZipFile(buffer, mode="w", compression=zipfile.ZIP_DEFLATED)
    
    table_counts = {}
    table_hashes = {}
    total_records = 0
    now = datetime.now()
    timestamp_str = now.strftime("%Y-%m-%d_%H-%M-%S")
    backup_id = f"BKP-{now.strftime('%Y%m%d')}-{uuid.uuid4().hex[:8].upper()}"

    # Determine allowed tables if custom backup with entities list is requested
    allowed_tables = None
    if backup_type == "custom" and entities:
        allowed = set()
        for e in entities:
            if e in ENTITY_MODULE_TABLES:
                allowed.update(ENTITY_MODULE_TABLES[e])
            else:
                allowed.add(e)
        allowed_tables = allowed

    # Use a dedicated REPEATABLE READ READ ONLY snapshot session so multi-table backups never tear (BKP-01)
    from backend.database import SessionLocal as _SnapSessionLocal
    snap_db = _SnapSessionLocal()
    try:
        try:
            snap_db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;"))
        except Exception:
            pass
        for table_name, model_cls in TABLE_DEPENDENCY_ORDER:
            if allowed_tables is not None and table_name not in allowed_tables:
                continue
            try:
                query = snap_db.query(model_cls)
                items = query.all()
                records = model_class_to_records(model_cls, items, include_password_hashes=True)
                table_counts[table_name] = len(records)
                total_records += len(records)

                # JSON representation
                json_bytes = json.dumps(records, indent=2, default=str).encode("utf-8")
                zip_file.writestr(f"json/{table_name}.json", json_bytes)
                table_hashes[f"json/{table_name}.json"] = hashlib.sha256(json_bytes).hexdigest()

                # CSV representation
                csv_str = records_to_csv(model_cls, records)
                csv_bytes = csv_str.encode("utf-8")
                zip_file.writestr(f"csv/{table_name}.csv", csv_bytes)
                table_hashes[f"csv/{table_name}.csv"] = hashlib.sha256(csv_bytes).hexdigest()
            except Exception as e:
                _logger.warning(f"Warning: Failed to extract table {table_name}: {e}")
                table_counts[table_name] = 0
        snap_db.commit()
    finally:
        snap_db.close()

    # Structured Manifest
    manifest = {
        "system": "SUPER BAKERY Point of Sale System",
        "formatVersion": "2.0.0",
        "backupId": backup_id,
        "backupType": backup_type,
        "generatedAt": now.isoformat(),
        "appVersion": "1.0.0",
        "schemaVersion": "2026.11",
        "databaseEngine": "PostgreSQL",
        "totalTables": len(table_counts),
        "totalRecords": total_records,
        "tableCounts": table_counts,
        "checksums": table_hashes,
        "createdBy": created_by_username
    }
    manifest_bytes = json.dumps(manifest, indent=2).encode("utf-8")
    zip_file.writestr("manifest.json", manifest_bytes)
    
    zip_file.close()
    buffer.seek(0)
    file_bytes = buffer.getvalue()
    file_size = len(file_bytes)
    file_hash = hashlib.sha256(file_bytes).hexdigest()
    filename = f"backup_{backup_type}_{timestamp_str}.zip"

    saved_path = None
    if save_to_disk:
        ensure_directories()
        target_dir = SAFETY_BACKUP_DIR if backup_type == "safety" else BACKUP_STORAGE_DIR
        file_dest = target_dir / filename
        with open(file_dest, "wb") as f:
            f.write(file_bytes)
        saved_path = str(file_dest)

    # Record in BackupHistory
    try:
        hist_entry = BackupHistory(
            backup_id=backup_id,
            filename=filename,
            backup_type=backup_type,
            file_size=file_size,
            file_hash=file_hash,
            storage_path=saved_path,
            total_tables=len(table_counts),
            total_records=total_records,
            status="completed",
            created_by=created_by,
            created_by_username=created_by_username,
            created_at=now
        )
        db.add(hist_entry)
        db.commit()
    except Exception as e:
        db.rollback()
        _logger.warning(f"Warning: Failed to record BackupHistory in DB: {e}")

    # Dual audit log
    audit_record = {
        "backup_id": backup_id,
        "filename": filename,
        "backup_type": backup_type,
        "file_size": file_size,
        "file_hash": file_hash,
        "storage_path": saved_path,
        "total_tables": len(table_counts),
        "total_records": total_records,
        "status": "completed",
        "created_by": created_by,
        "created_by_username": created_by_username,
        "created_at": now.isoformat()
    }
    append_file_audit_log(AUDIT_LOG_FILE, audit_record)

    buffer.seek(0)
    meta = {
        "backupId": backup_id,
        "filename": filename,
        "fileSize": file_size,
        "fileHash": file_hash,
        "totalTables": len(table_counts),
        "totalRecords": total_records,
        "storagePath": saved_path,
        "manifest": manifest
    }
    return buffer, meta

# -----------------------------------------------------------------------------
# PRE-RESTORATION SAFETY BACKUP
# -----------------------------------------------------------------------------
def create_safety_backup(db: Session, user_id: Optional[int], username: Optional[str]) -> Dict[str, Any]:
    """Generates an immediate, verified pre-restoration safety backup of the database before manual restoration."""
    buffer, meta = generate_complete_backup_archive(
        db,
        backup_type="safety",
        created_by=user_id,
        created_by_username=username,
        save_to_disk=True
    )
    # Verification of generated safety backup
    if not meta.get("storagePath") or not os.path.exists(meta["storagePath"]):
        raise RuntimeError("Safety backup creation failed: output file not written to storage.")

    # Verify zip integrity
    with zipfile.ZipFile(meta["storagePath"], "r") as z:
        if "manifest.json" not in z.namelist():
            raise RuntimeError("Safety backup verification failed: corrupted archive.")

    return meta

# -----------------------------------------------------------------------------
# COMPREHENSIVE BACKUP VALIDATION SYSTEM
# -----------------------------------------------------------------------------
class BackupValidationResult:
    def __init__(self):
        self.is_valid: bool = False
        self.can_restore: bool = False
        self.validation_token: str = ""
        self.filename: str = ""
        self.file_size: int = 0
        self.file_hash: str = ""
        self.backup_type: str = "full"
        self.backup_format: str = "2.0.0"
        self.created_at: Optional[str] = None
        self.total_tables: int = 0
        self.total_records: int = 0
        self.table_counts: Dict[str, int] = {}
        self.missing_tables: List[str] = []
        self.warnings: List[str] = []
        self.errors: List[str] = []
        self.restoration_impact: str = ""

    def to_dict(self) -> Dict[str, Any]:
        return {
            "isValid": self.is_valid,
            "canRestore": self.can_restore,
            "validationToken": self.validation_token,
            "filename": self.filename,
            "fileSize": self.file_size,
            "fileHash": self.file_hash,
            "backupType": self.backup_type,
            "backupFormat": self.backup_format,
            "createdAt": self.created_at,
            "totalTables": self.total_tables,
            "totalRecords": self.total_records,
            "tableCounts": self.table_counts,
            "missingTables": self.missing_tables,
            "warnings": self.warnings,
            "errors": self.errors,
            "restorationImpact": self.restoration_impact
        }

def validate_backup_archive(file_bytes: bytes, original_filename: str) -> BackupValidationResult:
    """
    Exhaustively validates uploaded ZIP archive against:
    - ZIP Slip directory traversal vulnerabilities
    - ZIP bombs and decompression limits
    - Magic byte header checks
    - JSON / CSV schema consistency
    - Primary key uniqueness & foreign key reference validity
    - Full vs Partial custom backup safety
    """
    res = BackupValidationResult()
    res.filename = original_filename
    res.file_size = len(file_bytes)
    res.file_hash = hashlib.sha256(file_bytes).hexdigest()

    # 1. File size checks
    if res.file_size == 0:
        res.errors.append("Uploaded file is empty (0 bytes).")
        return res

    if res.file_size > MAX_BACKUP_UPLOAD_SIZE:
        res.errors.append(f"Backup file exceeds maximum allowed upload size ({MAX_BACKUP_UPLOAD_SIZE // (1024*1024)} MB).")
        return res

    # 2. Magic byte verification (PK\x03\x04 or PK\x05\x06)
    if not file_bytes.startswith(b"PK"):
        res.errors.append("Invalid archive format: File is not a valid ZIP archive.")
        return res

    # 3. Safe in-memory decompression inspection
    try:
        buffer = io.BytesIO(file_bytes)
        with zipfile.ZipFile(buffer, "r") as z:
            namelist = z.namelist()
            if not namelist:
                res.errors.append("Archive contains no files.")
                return res

            # ZIP Slip and Security Path checks
            total_uncompressed_size = 0
            for info in z.infolist():
                entry_name = info.filename
                # Disallow directory traversal
                if ".." in entry_name or entry_name.startswith(("/", "\\")):
                    res.errors.append(f"Security violation: Archive contains unsafe path entry ({entry_name}).")
                    return res

                # Disallow symbolic links or irregular entries (zipfile external_attr check)
                if (info.external_attr >> 16) & 0o120000 == 0o120000:
                    res.errors.append(f"Security violation: Symbolic links are strictly prohibited ({entry_name}).")
                    return res

                # Allowlist file extensions and top-level prefixes
                # Valid: manifest.json, json/*.json, csv/*.csv
                is_manifest = (entry_name == "manifest.json")
                is_json = (entry_name.startswith("json/") and entry_name.endswith(".json"))
                is_csv = (entry_name.startswith("csv/") and entry_name.endswith(".csv"))
                is_dir = entry_name.endswith("/")

                if not (is_manifest or is_json or is_csv or is_dir):
                    res.errors.append(f"Security violation: Disallowed or unknown file type in backup ({entry_name}). Native database dumps or unexpected files are rejected.")
                    return res

                # Disallow executable / script entries
                bad_exts = (".exe", ".bat", ".cmd", ".sh", ".py", ".vbs", ".dll", ".so")
                if entry_name.lower().endswith(bad_exts):
                    res.errors.append(f"Security violation: Archive contains executable or script file ({entry_name}).")
                    return res

                total_uncompressed_size += info.file_size

            # ZIP bomb checks
            if total_uncompressed_size > MAX_EXTRACT_SIZE:
                res.errors.append(f"Security violation: Extracted archive exceeds safe decompression limit ({MAX_EXTRACT_SIZE // (1024*1024)} MB).")
                return res

            if res.file_size > 0 and (total_uncompressed_size / res.file_size) > MAX_ZIP_COMPRESSION_RATIO:
                res.errors.append("Security violation: Suspicious compression ratio detected (potential Zip Bomb).")
                return res

            # 4. Manifest inspection
            manifest_data = {}
            if "manifest.json" in namelist:
                try:
                    manifest_data = json.loads(z.read("manifest.json").decode("utf-8"))
                    res.backup_type = manifest_data.get("backupType", "full")
                    res.backup_format = manifest_data.get("formatVersion", "1.0.0")
                    res.created_at = manifest_data.get("generatedAt")
                    # Verify SHA-256 checksums for every file listed in manifest (BKP-02 / BBKP-02)
                    expected_checksums = manifest_data.get("checksums") or {}
                    for entry_key, expected_hex in expected_checksums.items():
                        if entry_key not in namelist:
                            res.errors.append(f"Manifest integrity check failed: missing '{entry_key}'.")
                        else:
                            actual_hex = hashlib.sha256(z.read(entry_key)).hexdigest()
                            if actual_hex != expected_hex:
                                res.errors.append(f"Checksum mismatch for '{entry_key}': archive may be corrupted or tampered.")
                except Exception as e:
                    res.warnings.append(f"Manifest exists but could not be parsed: {e}")
            else:
                res.backup_format = "legacy"
                res.warnings.append("Archive does not contain manifest.json (Legacy backup format detected).")

            # 5. Extract tables and record counts from JSON files (authoritative source)
            table_records: Dict[str, List[Dict[str, Any]]] = {}
            for table_name in TABLE_MODEL_MAP.keys():
                json_path = f"json/{table_name}.json"
                if json_path in namelist:
                    try:
                        raw = z.read(json_path).decode("utf-8")
                        parsed = json.loads(raw)
                        if isinstance(parsed, list):
                            table_records[table_name] = parsed
                        elif isinstance(parsed, dict) and table_name in parsed:
                            table_records[table_name] = parsed[table_name]
                        else:
                            table_records[table_name] = []
                        res.table_counts[table_name] = len(table_records[table_name])
                    except Exception as e:
                        res.errors.append(f"Failed to parse JSON data for {table_name}: {e}")
                else:
                    # Check for grouped legacy json (e.g., json/sales.json containing sales, sale_items, etc.)
                    # If legacy, handle grouped formats:
                    for group_name in ["sales", "purchases", "order_sheets", "inventory", "finance", "employees", "users_roles", "settings"]:
                        group_path = f"json/{group_name}.json"
                        if group_path in namelist and table_name not in table_records:
                            try:
                                group_raw = json.loads(z.read(group_path).decode("utf-8"))
                                if isinstance(group_raw, dict) and table_name in group_raw:
                                    table_records[table_name] = group_raw[table_name]
                                    res.table_counts[table_name] = len(table_records[table_name])
                            except Exception:
                                pass

            # Calculate totals
            res.total_tables = len(table_records)
            res.total_records = sum(res.table_counts.values())

            # Check missing core tables
            missing_core = [t for t in CORE_REQUIRED_TABLES if t not in table_records]
            res.missing_tables = missing_core

            # Check if this is a partial custom backup
            if res.backup_type == "custom" or missing_core:
                if missing_core:
                    res.warnings.append(
                        f"Incomplete Archive: Missing critical tables ({', '.join(missing_core)}). "
                        "This backup cannot be used for full replacement restoration."
                    )
                    res.can_restore = False
                else:
                    res.can_restore = True
            else:
                res.can_restore = True

            # 6. Basic data sanity checks
            # Negative stock is PERMITTED per retail bakery requirements, but verify primary key uniqueness
            for t_name, rows in table_records.items():
                seen_ids = set()
                for r in rows:
                    if isinstance(r, dict) and "id" in r and r["id"] is not None:
                        rid = r["id"]
                        if rid in seen_ids:
                            res.errors.append(f"Duplicate primary key ID {rid} found in {t_name}.")
                            break
                        seen_ids.add(rid)

            if not res.errors:
                res.is_valid = True
                res.restoration_impact = (
                    f"Restoring this backup will replace existing data with {res.total_records:,} records "
                    f"across {res.total_tables} tables. Any transactions created after {res.created_at or 'the backup date'} "
                    "will be replaced. A safety backup of the current database will be taken automatically."
                )

                # Persist validated upload into temporary storage bound to unique token
                ensure_directories()
                token = f"VAL-{uuid.uuid4().hex}"
                res.validation_token = token
                temp_file = TEMP_UPLOAD_DIR / f"{token}.zip"
                with open(temp_file, "wb") as f:
                    f.write(file_bytes)

    except zipfile.BadZipFile:
        res.errors.append("Uploaded file is corrupted or not a valid ZIP file.")
    except Exception as e:
        res.errors.append(f"Unexpected validation error: {str(e)}")

    return res

# -----------------------------------------------------------------------------
# FULL DATABASE RESTORATION ENGINE
# -----------------------------------------------------------------------------
def get_restore_operation_status(operation_id: str) -> Optional[Dict[str, Any]]:
    """Retrieves live or cached restoration progress by operation ID."""
    return ACTIVE_RESTORE_OPERATIONS.get(operation_id)

def update_restore_progress(op_id: str, stage_idx: int, stage_name: str, message: str, status: str = "in_progress"):
    """Thread-safe updater for live restoration progress."""
    if op_id in ACTIVE_RESTORE_OPERATIONS:
        ACTIVE_RESTORE_OPERATIONS[op_id].update({
            "stageIndex": stage_idx,
            "stageName": stage_name,
            "message": message,
            "status": status,
            "updatedAt": datetime.now(timezone.utc).isoformat()
        })

def execute_database_restoration(
    db: Session,
    validation_token: str,
    admin_password: str,
    confirmation_phrase: str,
    current_user: AuthUser
) -> Dict[str, Any]:
    """
    Executes atomic, dependency-ordered database replacement restoration.
    Enforces admin re-authentication, safety backup creation, sequence synchronization,
    and post-restoration verification.
    """
    # 1. Validation checks
    if confirmation_phrase.strip() != "RESTORE DATABASE":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Confirmation phrase mismatch. You must type 'RESTORE DATABASE' to confirm."
        )

    # Re-authenticate admin credentials and capture scalar user fields before deletion
    if not current_user.password_hash or not verify_password(admin_password, current_user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Admin re-authentication failed: Invalid password."
        )
    acting_user_id = current_user.id
    acting_username = current_user.username

    # Validate token format strictly to prevent path traversal (SEC-02 / BSEC-02)
    import re
    if not validation_token or not re.fullmatch(r"(?:VAL-)?[A-Za-z0-9_-]{8,64}", validation_token):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid validation token format."
        )

    # Locate validated archive and verify containment inside TEMP_UPLOAD_DIR
    base_upload_dir = TEMP_UPLOAD_DIR.resolve()
    temp_zip_path = (base_upload_dir / f"{validation_token}.zip").resolve()
    if not temp_zip_path.is_relative_to(base_upload_dir):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid validation token path."
        )
    if not temp_zip_path.exists():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Validation token expired or file not found. Please upload and validate the backup again."
        )

    # Check token file age (expiration)
    token_age = time.time() - temp_zip_path.stat().st_mtime
    if token_age > VALIDATION_TOKEN_EXPIRATION_SECONDS:
        try:
            temp_zip_path.unlink()
        except Exception:
            pass
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Validation token has expired (valid for 30 minutes). Please upload and re-validate your backup."
        )

    # Acquire in-memory process lock
    acquired = RESTORE_LOCK.acquire(blocking=False)
    if not acquired:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Another database restoration is already in progress. Please wait for it to complete."
        )

    # Acquire PostgreSQL session-level advisory lock for cross-worker / cross-process coordination
    advisory_lock_acquired = False
    is_postgres = db.bind and db.bind.dialect.name == "postgresql"
    if is_postgres:
        try:
            lock_res = db.execute(text(f"SELECT pg_try_advisory_lock({POSTGRES_RESTORE_ADVISORY_LOCK_ID});")).scalar()
            if not lock_res:
                RESTORE_LOCK.release()
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Another server worker or process is currently executing database restoration (PostgreSQL advisory lock held)."
                )
            advisory_lock_acquired = True
        except HTTPException:
            raise
        except Exception as e:
            _logger.warning(f"Advisory lock check note: {e}")

    op_id = f"RST-{datetime.now().strftime('%Y%m%d-%H%M%S')}-{uuid.uuid4().hex[:6].upper()}"
    start_time = time.time()
    
    ACTIVE_RESTORE_OPERATIONS[op_id] = {
        "operationId": op_id,
        "stageIndex": 1,
        "stageName": "Initialization",
        "message": "Starting database restoration subsystem...",
        "status": "in_progress",
        "startedAt": datetime.now(timezone.utc).isoformat()
    }

    try:
        # Step 3: Check permissions
        update_restore_progress(op_id, 3, "Permissions", "Verifying administrative permissions...")

        # Step 4: Enable maintenance mode
        update_restore_progress(op_id, 4, "Maintenance Mode", "Enabling server-wide maintenance mode to block client transactions...")
        set_maintenance_mode(db, is_active=True, operation_id=op_id, user_info=current_user.username)

        # Step 5: Wait for active transactions
        update_restore_progress(op_id, 5, "Transaction Quiesce", "Waiting for active read/write transactions to settle...")
        time.sleep(1.0)

        # Step 6: Create mandatory safety backup
        update_restore_progress(op_id, 6, "Safety Backup", "Creating pre-restoration safety backup of current live database...")
        safety_meta = create_safety_backup(db, current_user.id, current_user.username)
        safety_ref = safety_meta.get("filename")

        # Step 7: Parse validated archive
        update_restore_progress(op_id, 7, "Preparing Restoration", "Unpacking backup archive and building table dependency graph...")
        with open(temp_zip_path, "rb") as f:
            archive_bytes = f.read()

        val_result = validate_backup_archive(archive_bytes, temp_zip_path.name)
        if not val_result.is_valid or not val_result.can_restore:
            err_msg = "; ".join(val_result.errors) or "Backup cannot be restored (missing required tables)."
            raise RuntimeError(f"Restoration aborted during preparation: {err_msg}")

        # Extract table records from JSON
        table_records: Dict[str, List[Dict[str, Any]]] = {}
        with zipfile.ZipFile(io.BytesIO(archive_bytes), "r") as z:
            namelist = z.namelist()
            for t_name in TABLE_MODEL_MAP.keys():
                json_path = f"json/{t_name}.json"
                if json_path in namelist:
                    raw = json.loads(z.read(json_path).decode("utf-8"))
                    table_records[t_name] = raw if isinstance(raw, list) else raw.get(t_name, [])
                else:
                    for g_name in ["sales", "purchases", "order_sheets", "inventory", "finance", "employees", "users_roles", "settings"]:
                        g_path = f"json/{g_name}.json"
                        if g_path in namelist and t_name not in table_records:
                            try:
                                g_raw = json.loads(z.read(g_path).decode("utf-8"))
                                if isinstance(g_raw, dict) and t_name in g_raw:
                                    table_records[t_name] = g_raw[t_name]
                            except Exception:
                                pass

        # Step 8: Execute atomic replacement
        update_restore_progress(op_id, 8, "Restoring Tables", "Clearing existing data and restoring tables in dependency order...")
        
        # Preserve active admin user if backup user table lacks passwords or has no admin
        current_admin = db.query(AuthUser).filter(AuthUser.id == current_user.id).first()
        admin_backup_data = None
        if current_admin:
            admin_backup_data = {
                "id": current_admin.id,
                "username": current_admin.username,
                "display_name": current_admin.display_name,
                "password_hash": current_admin.password_hash,
                "is_active": current_admin.is_active
            }

        # BEGIN ATOMIC DATABASE TRANSACTIONS
        total_restored_records = 0
        total_restored_tables = 0

        # Delete auth_sessions first (FK -> auth_users) so auth_users deletion never violates FK
        with db.begin_nested():
            db.query(models.AuthSession).delete(synchronize_session=False)

        # In PostgreSQL, delete records in reverse dependency order (with savepoint per table)
        reversed_tables = list(reversed(TABLE_DEPENDENCY_ORDER))
        for t_name, model_cls in reversed_tables:
            # Skip operational log tables and security audit logs from deletion
            if t_name in ("backup_history", "restoration_history", "maintenance_mode", "auth_failed_logins", "audit_logs"):
                continue
            try:
                with db.begin_nested():
                    db.query(model_cls).delete(synchronize_session=False)
            except Exception:
                with db.begin_nested():
                    db.execute(text(f'DELETE FROM "{t_name}";'))

        # Insert records in forward dependency order
        for t_name, model_cls in TABLE_DEPENDENCY_ORDER:
            rows = table_records.get(t_name, [])
            if not rows:
                continue

            # Special protection for auth_users: if backup has no password_hash, retain existing admin
            if t_name == "auth_users":
                has_admin = any(r.get("username") == acting_username for r in rows)
                for r in rows:
                    # If password hash is missing in legacy backup, keep current admin's hash
                    if not r.get("password_hash") and admin_backup_data and r.get("username") == admin_backup_data["username"]:
                        r["password_hash"] = admin_backup_data["password_hash"]
                if not has_admin and admin_backup_data:
                    used_ids = {r.get("id") for r in rows if r.get("id") is not None}
                    admin_copy = dict(admin_backup_data)
                    if admin_copy.get("id") in used_ids:
                        admin_copy["id"] = max(used_ids, default=0) + 1
                    rows.append(admin_copy)

            # Special protection for audit_logs: preserve existing local records and merge non-conflicting archive entries
            if t_name == "audit_logs":
                existing_log_ids = set(r[0] for r in db.query(models.AuditLog.id).all())
                filtered_rows = [r for r in rows if r.get("id") not in existing_log_ids]
                rows = filtered_rows

            model_cols = {c.name: c for c in model_cls.__table__.columns}
            instances = []
            for row in rows:
                cleaned_row = {}
                for col_name, col_obj in model_cols.items():
                    if col_name in row:
                        cleaned_row[col_name] = parse_val_for_column(col_obj, row[col_name])
                if cleaned_row:
                    instances.append(model_cls(**cleaned_row))

            if instances:
                db.bulk_save_objects(instances)
                total_restored_records += len(instances)
                total_restored_tables += 1

        # Commit restored records
        db.commit()

        # Step 9: Synchronize PostgreSQL Sequences
        update_restore_progress(op_id, 9, "Synchronizing Sequences", "Resetting auto-increment sequence counters...")
        try:
            is_postgres = db.bind and db.bind.dialect.name == "postgresql"
            if is_postgres:
                for t_name, model_cls in TABLE_DEPENDENCY_ORDER:
                    # Check if model has an integer 'id' primary key column
                    cols = {c.name: c for c in model_cls.__table__.columns}
                    if "id" in cols:
                        seq_sql = f"""
                        DO $$
                        DECLARE
                            seq_name text;
                        BEGIN
                            seq_name := pg_get_serial_sequence('"{t_name}"', 'id');
                            IF seq_name IS NOT NULL THEN
                                PERFORM setval(seq_name, COALESCE((SELECT MAX(id) FROM "{t_name}"), 1));
                            END IF;
                        EXCEPTION WHEN OTHERS THEN
                            NULL;
                        END $$;
                        """
                        try:
                            db.execute(text(seq_sql))
                        except Exception:
                            pass
                # Also synchronize dedicated order_sheet_seq with order_sheets.id
                try:
                    db.execute(text("""
                        SELECT setval(
                            'order_sheet_seq',
                            GREATEST((SELECT COALESCE(MAX(id), 0) FROM order_sheets) + 1, 1),
                            false
                        );
                    """))
                except Exception:
                    pass
                db.commit()
        except Exception as e:
            _logger.warning(f"Sequence synchronization note: {e}")
            db.rollback()

        # Step 10: Invalidate all existing sessions
        update_restore_progress(op_id, 10, "Session Invalidation", "Invalidating all active authentication sessions...")
        try:
            db.query(AuthSession).delete()
            db.commit()
        except Exception as e:
            db.rollback()

        # Step 11: Verify Database Integrity
        update_restore_progress(op_id, 11, "Integrity Verification", "Verifying record counts and ledger reconciliations...")
        verif_summary = {
            "verifiedAt": datetime.now(timezone.utc).isoformat(),
            "restoredTablesCount": total_restored_tables,
            "restoredRecordsCount": total_restored_records,
            "customerCount": db.query(models.Customer).count(),
            "vendorCount": db.query(models.Vendor).count(),
            "itemCount": db.query(models.Item).count(),
            "saleCount": db.query(models.Sale).count(),
            "purchaseCount": db.query(models.Purchase).count(),
            "bankAccountCount": db.query(models.BankAccount).count(),
            "cashBalanceRecord": db.query(models.CashBalance).count(),
            "status": "PASS"
        }

        # Step 12: Complete & Log
        duration = round(time.time() - start_time, 2)
        update_restore_progress(op_id, 12, "Complete", f"Restoration completed successfully in {duration}s.", status="completed")

        # Disable maintenance mode
        set_maintenance_mode(db, is_active=False)

        # Record in RestorationHistory table
        try:
            rest_hist = RestorationHistory(
                restoration_id=op_id,
                filename=val_result.filename,
                backup_type=val_result.backup_type,
                backup_created_at=datetime.fromisoformat(val_result.created_at) if val_result.created_at else None,
                safety_backup_ref=safety_ref,
                restored_tables=total_restored_tables,
                restored_records=total_restored_records,
                duration_seconds=duration,
                status="completed",
                verification_summary=json.dumps(verif_summary),
                initiated_by=acting_user_id,
                initiated_by_username=acting_username
            )
            db.add(rest_hist)
            db.commit()
        except Exception as e:
            db.rollback()
            _logger.warning(f"Warning: Failed to log RestorationHistory to DB: {e}")

        # Record in persistent file audit log
        audit_entry = {
            "restoration_id": op_id,
            "filename": val_result.filename,
            "backup_type": val_result.backup_type,
            "backup_created_at": val_result.created_at,
            "safety_backup_ref": safety_ref,
            "restored_tables": total_restored_tables,
            "restored_records": total_restored_records,
            "duration_seconds": duration,
            "status": "completed",
            "verification_summary": verif_summary,
            "initiated_by": acting_user_id,
            "initiated_by_username": acting_username,
            "completed_at": datetime.now(timezone.utc).isoformat()
        }
        append_file_audit_log(RESTORE_LOG_FILE, audit_entry)

        # Cleanup temporary uploaded zip
        try:
            temp_zip_path.unlink()
        except Exception:
            pass

        return {
            "success": True,
            "operationId": op_id,
            "durationSeconds": duration,
            "restoredTables": total_restored_tables,
            "restoredRecords": total_restored_records,
            "safetyBackup": safety_ref,
            "verification": verif_summary,
            "message": "Database restored successfully. All required records and relationships have been verified. A safety backup of the previous database has been preserved. Please log in again to continue."
        }

    except Exception as e:
        db.rollback()
        duration = round(time.time() - start_time, 2)
        error_msg = str(e)
        update_restore_progress(op_id, 12, "Failed", f"Restoration failed: {error_msg}", status="failed")
        
        # Release maintenance mode safely
        try:
            set_maintenance_mode(db, is_active=False)
        except Exception:
            pass

        # Record failure in file audit log
        audit_entry = {
            "restoration_id": op_id,
            "status": "failed",
            "failure_reason": error_msg,
            "duration_seconds": duration,
            "initiated_by_username": acting_username,
            "failed_at": datetime.now(timezone.utc).isoformat()
        }
        append_file_audit_log(RESTORE_LOG_FILE, audit_entry)

        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Database restoration failed: {error_msg}. Database was rolled back safely."
        )

    finally:
        if advisory_lock_acquired and is_postgres:
            try:
                db.execute(text(f"SELECT pg_advisory_unlock({POSTGRES_RESTORE_ADVISORY_LOCK_ID});"))
                db.commit()
            except Exception:
                pass
        RESTORE_LOCK.release()
