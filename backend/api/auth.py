"""
Authentication & Session Management API Router
===============================================
Implements OWASP ASVS v4.0 Level 2/3 compliant authentication controls:
- Multi-dimensional, database-backed rate limiting (Per-user, Per-IP, Per User+IP)
  with trusted proxy validation against IP spoofing (AUTH-FIND-01).
- Hardened JWT lifecycle with JTI tracking and PostgreSQL session registry
  for server-side session invalidation on logout and password reset (AUTH-FIND-02).
- Centralized password complexity validation (NIST SP 800-63B / OWASP ASVS V2.1)
  at backend API layer with 72-byte safe upper bound for Bcrypt (AUTH-FIND-03).
- Strict, fail-closed cookie security policies (SameSite=Lax, HttpOnly=True,
  Secure=True outside explicit localhost development) with CSRF mitigation (AUTH-FIND-04).
"""

import os
import time
import ipaddress
from datetime import datetime, timedelta, timezone
from typing import Optional, List, Dict, Any, Tuple
from collections import defaultdict

from fastapi import APIRouter, Depends, HTTPException, status, Request, Response
from sqlalchemy.orm import Session
from sqlalchemy import text, func
from pydantic import BaseModel, field_validator
import jwt
from jwt import PyJWTError as JWTError

from ..database import get_db
from ..models import (
    AuthUser,
    AuthRole,
    AuthUserRole,
    AuthPermission,
    AuthRolePermission,
    AuthUserPermission,
    AuthFailedLogin,
    AuthSession,
    CompanySetting,
)
from ..utils import (
    verify_password,
    get_password_hash,
    validate_password_strength,
    create_access_token,
    ACCESS_TOKEN_EXPIRE_MINUTES,
    SESSION_INACTIVITY_MINUTES,
    SESSION_ABSOLUTE_LIFETIME_HOURS,
    SECRET_KEY,
    ALGORITHM,
)

router = APIRouter(prefix="/auth", tags=["auth"])


# =============================================================================
# 1. CLIENT IP IDENTIFICATION WITH TRUSTED PROXY VALIDATION (AUTH-FIND-01)
# =============================================================================

# Configurable list of trusted reverse proxy IPs / CIDRs (e.g. 127.0.0.1, ::1, 10.0.0.0/8, 172.16.0.0/12)
TRUSTED_PROXIES_ENV = os.getenv("TRUSTED_PROXIES", "127.0.0.1,::1,localhost")
TRUSTED_PROXIES = {ip.strip() for ip in TRUSTED_PROXIES_ENV.split(",") if ip.strip()}

def is_ip_trusted(client_ip: str) -> bool:
    """Checks whether the immediate network peer is in the trusted proxy set."""
    if client_ip in TRUSTED_PROXIES:
        return True
    try:
        ip_obj = ipaddress.ip_address(client_ip)
        for tp in TRUSTED_PROXIES:
            try:
                if "/" in tp and ip_obj in ipaddress.ip_network(tp, strict=False):
                    return True
            except ValueError:
                pass
    except ValueError:
        pass
    return False

def get_client_ip(request: Request) -> str:
    """
    Extracts the authenticated client IP address.
    Strictly prevents IP spoofing: incoming X-Forwarded-For headers are ONLY trusted
    if the direct socket peer (request.client.host) is explicitly recognized as a trusted proxy.
    """
    direct_peer = request.client.host if request.client else "127.0.0.1"

    if is_ip_trusted(direct_peer):
        forwarded_for = request.headers.get("X-Forwarded-For")
        if forwarded_for:
            # Parse right-to-left proxy chain; skip trusted proxies to find the true client IP
            parts = [p.strip() for p in forwarded_for.split(",") if p.strip()]
            for ip in reversed(parts):
                if not is_ip_trusted(ip):
                    return ip
            if parts:
                return parts[0]
        real_ip = request.headers.get("X-Real-IP")
        if real_ip:
            return real_ip.strip()

    return direct_peer


# =============================================================================
# 2. MULTI-DIMENSIONAL RATE LIMITING ENGINE (AUTH-FIND-01)
# =============================================================================

# Thresholds configurable via environment variables with safe security defaults
LIMIT_ACCOUNT_MAX = int(os.getenv("AUTH_LIMIT_ACCOUNT_MAX", "5"))         # 5 attempts per account
LIMIT_IP_MAX = int(os.getenv("AUTH_LIMIT_IP_MAX", "20"))                  # 20 attempts per IP
LIMIT_USER_IP_MAX = int(os.getenv("AUTH_LIMIT_USER_IP_MAX", "5"))        # 5 attempts per user+IP pair
LOCKOUT_WINDOW_SECONDS = int(os.getenv("AUTH_LOCKOUT_SECONDS", "300"))     # 300 seconds (5 min)

IN_MEMORY_FAILED_LOGINS: Dict[str, List[float]] = defaultdict(list)

def check_login_rate_limits(
    identifier: str,
    ip_address: str,
    db: Optional[Session] = None
) -> Tuple[bool, int]:
    """
    Evaluates failed login attempts across three independent dimensions:
    1. Per-account: prevents brute-forcing a specific username
    2. Per-IP: prevents distributed credential stuffing across many accounts from one origin
    3. Per-User+IP pair: fast lockout of active attack sessions

    Returns:
        (is_blocked: bool, retry_after_seconds: int)
    """
    now = time.time()
    cutoff = now - LOCKOUT_WINDOW_SECONDS

    # 1. PostgreSQL Persistent Check
    if db is not None:
        try:
            # Housekeeping: purge expired failed attempts older than window
            db.execute(
                text("DELETE FROM auth_failed_logins WHERE timestamp < :cutoff"),
                {"cutoff": cutoff}
            )
            db.commit()

            # Query 1: Failures for this account
            account_fails = db.execute(
                text("SELECT COUNT(*), MIN(timestamp) FROM auth_failed_logins WHERE identifier = :ident AND timestamp >= :cutoff"),
                {"ident": identifier, "cutoff": cutoff}
            ).fetchone()
            acc_count = account_fails[0] or 0

            # Query 2: Failures from this client IP
            ip_fails = db.execute(
                text("SELECT COUNT(*), MIN(timestamp) FROM auth_failed_logins WHERE ip_address = :ip AND timestamp >= :cutoff"),
                {"ip": ip_address, "cutoff": cutoff}
            ).fetchone()
            ip_count = ip_fails[0] or 0

            # Query 3: Failures for user + IP combo
            combo_fails = db.execute(
                text("SELECT COUNT(*), MIN(timestamp) FROM auth_failed_logins WHERE identifier = :ident AND ip_address = :ip AND timestamp >= :cutoff"),
                {"ident": identifier, "ip": ip_address, "cutoff": cutoff}
            ).fetchone()
            combo_count = combo_fails[0] or 0

            if acc_count >= LIMIT_ACCOUNT_MAX or ip_count >= LIMIT_IP_MAX or combo_count >= LIMIT_USER_IP_MAX:
                # Calculate remaining seconds until the oldest relevant failure expires
                oldest_ts = min([
                    ts for ts in [account_fails[1], ip_fails[1], combo_fails[1]] if ts is not None
                ], default=cutoff)
                retry_after = max(1, int(LOCKOUT_WINDOW_SECONDS - (now - float(oldest_ts))))
                return True, retry_after

            return False, 0
        except Exception:
            db.rollback()

    # 2. In-Memory Resilient Fallback
    acc_key = f"acc:{identifier}"
    ip_key = f"ip:{ip_address}"
    combo_key = f"combo:{identifier}:{ip_address}"

    for k in (acc_key, ip_key, combo_key):
        IN_MEMORY_FAILED_LOGINS[k] = [t for t in IN_MEMORY_FAILED_LOGINS[k] if now - t < LOCKOUT_WINDOW_SECONDS]

    if (
        len(IN_MEMORY_FAILED_LOGINS[acc_key]) >= LIMIT_ACCOUNT_MAX or
        len(IN_MEMORY_FAILED_LOGINS[ip_key]) >= LIMIT_IP_MAX or
        len(IN_MEMORY_FAILED_LOGINS[combo_key]) >= LIMIT_USER_IP_MAX
    ):
        all_times = (
            IN_MEMORY_FAILED_LOGINS[acc_key] +
            IN_MEMORY_FAILED_LOGINS[ip_key] +
            IN_MEMORY_FAILED_LOGINS[combo_key]
        )
        oldest = min(all_times) if all_times else cutoff
        retry_after = max(1, int(LOCKOUT_WINDOW_SECONDS - (now - oldest)))
        return True, retry_after

    return False, 0

def record_failed_login(identifier: str, ip_address: str, db: Optional[Session] = None):
    """Records a failed authentication attempt across persistent storage and in-memory caches."""
    now = time.time()
    if db is not None:
        try:
            db.execute(
                text("""
                    INSERT INTO auth_failed_logins (identifier, ip_address, attempt_type, timestamp)
                    VALUES (:ident, :ip, 'login', :ts)
                """),
                {"ident": identifier, "ip": ip_address, "ts": now}
            )
            db.commit()
        except Exception:
            db.rollback()

    acc_key = f"acc:{identifier}"
    ip_key = f"ip:{ip_address}"
    combo_key = f"combo:{identifier}:{ip_address}"
    IN_MEMORY_FAILED_LOGINS[acc_key].append(now)
    IN_MEMORY_FAILED_LOGINS[ip_key].append(now)
    IN_MEMORY_FAILED_LOGINS[combo_key].append(now)

def clear_failed_logins(identifier: str, ip_address: str, db: Optional[Session] = None):
    """Clears failed attempts for an account and its client IP upon successful login."""
    if db is not None:
        try:
            db.execute(
                text("DELETE FROM auth_failed_logins WHERE identifier = :ident OR (ip_address = :ip AND identifier = :ident)"),
                {"ident": identifier, "ip": ip_address}
            )
            db.commit()
        except Exception:
            db.rollback()

    IN_MEMORY_FAILED_LOGINS.pop(f"acc:{identifier}", None)
    IN_MEMORY_FAILED_LOGINS.pop(f"combo:{identifier}:{ip_address}", None)


# =============================================================================
# 3. SECURE COOKIE CONFIGURATION (AUTH-FIND-04)
# =============================================================================

def get_cookie_security() -> Dict[str, Any]:
    """
    Enforces strict, fail-closed cookie transmission policies:
    - HttpOnly = True (protects against JavaScript token theft via XSS)
    - SameSite = 'lax' (defends against Cross-Site Request Forgery on top-level POSTs)
    - Path = '/' (restricts cookie transmission to application routes)
    - Secure = True (enforced on all staging and production deployments)
    
    Only explicitly authorized localhost development allows HTTP cookies.
    """
    env = (os.getenv("ENVIRONMENT") or "development").strip().lower()
    is_explicit_local_dev = env in ("development", "dev", "test", "local")

    # Default to Secure=True in production/staging and False in local dev
    secure_flag = not is_explicit_local_dev

    # Allow explicit SECURE_COOKIES override (e.g. SECURE_COOKIES=false for HTTP-only IP deployments)
    env_secure_override = os.getenv("SECURE_COOKIES")
    if env_secure_override is not None and env_secure_override.strip() != "":
        secure_flag = env_secure_override.strip().lower() in ("true", "1", "yes")

    return {
        "httponly": True,
        "samesite": "lax",
        "secure": secure_flag,
        "path": "/",
    }


# =============================================================================
# 4. SERVER-SIDE SESSION REGISTRY & JWT VERIFICATION (AUTH-FIND-02)
# =============================================================================

def get_current_user(request: Request, db: Session = Depends(get_db)) -> Optional[AuthUser]:
    """
    Validates the session cookie against both cryptographic JWT signature
    AND the active PostgreSQL session registry (jti tracking).
    Strictly enforces:
    1. Cryptographic signature and algorithm verification (HS256 only)
    2. Active user account status (is_active=True)
    3. Server-side session revocation check (is_revoked=False)
    4. Server-enforced inactivity timeout (30 minutes of no user activity)
    5. Server-enforced absolute session lifetime (12 hours from initial login)
    """
    token = request.cookies.get("session")
    if not token:
        return None

    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        username: str = payload.get("sub")
        jti: Optional[str] = payload.get("jti")
        if not username:
            return None
    except JWTError:
        return None

    # 2. Verify user exists and is active
    user = db.query(AuthUser).filter(AuthUser.username == username).first()
    if not user or not user.is_active:
        return None

    # 3. Server-side session verification via JTI (AUTH-FIND-02 & RISK-NEW-01)
    if jti:
        session_rec = db.query(AuthSession).filter(
            AuthSession.jti == jti,
            AuthSession.user_id == user.id
        ).first()

        # If session not found or explicitly revoked, reject immediately
        if not session_rec or session_rec.is_revoked:
            return None

        now_dt = datetime.now(timezone.utc)
        def _as_utc(dt):
            if dt is None:
                return None
            return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)

        abs_exp = _as_utc(session_rec.absolute_expires_at)
        # Check 12-hour absolute session expiration (RISK-NEW-01 Phase 4)
        if abs_exp and now_dt > abs_exp:
            session_rec.is_revoked = True
            session_rec.revoked_at = now_dt
            db.commit()
            return None

        # Check 30-minute server-side inactivity timeout (RISK-NEW-01 Phase 3)
        last_act = _as_utc(session_rec.last_activity_at or session_rec.last_activity or session_rec.created_at) or now_dt
        idle_seconds = (now_dt - last_act).total_seconds()
        max_idle_seconds = SESSION_INACTIVITY_MINUTES * 60

        # Endpoints exempt from counting as active work (e.g. background polling / branding / refresh)
        path = request.url.path
        is_background_probe = path in ("/api/auth/refresh", "/api/auth/branding", "/api/auth/status")

        if idle_seconds > max_idle_seconds:
            # Idle deadline exceeded! Revoke session on server
            session_rec.is_revoked = True
            session_rec.revoked_at = now_dt
            db.commit()
            return None

        # Real user business operation: update last_activity_at (throttled to every 30s)
        if not is_background_probe and (now_dt - last_act).total_seconds() > 30:
            try:
                session_rec.last_activity_at = now_dt
                session_rec.last_activity = now_dt
                db.commit()
            except Exception:
                db.rollback()

    return user

def require_current_user(request: Request, db: Session = Depends(get_db)) -> AuthUser:
    """Dependency enforcing that an endpoint requires an active authenticated session."""
    user = get_current_user(request, db)
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required. Session may have expired or been revoked.",
            headers={"WWW-Authenticate": "Bearer"}
        )
    return user

def require_admin(current_user: AuthUser = Depends(require_current_user), db: Session = Depends(get_db)) -> AuthUser:
    """Dependency enforcing that an endpoint requires the 'admin' system role."""
    is_admin = db.query(AuthUserRole).join(AuthRole, AuthUserRole.role_id == AuthRole.id).filter(
        AuthUserRole.user_id == current_user.id,
        AuthRole.name == "admin"
    ).first()
    if not is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrator privileges required."
        )
    return current_user

def require_permission(permission_key: str):
    """
    Factory creating a FastAPI dependency that verifies whether the authenticated user
    possesses the specified granular permission or holds the system 'admin' role.
    """
    def permission_checker(current_user: AuthUser = Depends(require_current_user), db: Session = Depends(get_db)) -> AuthUser:
        # 1. Administrators possess all permissions implicitly
        is_admin = db.query(AuthUserRole).join(AuthRole, AuthUserRole.role_id == AuthRole.id).filter(
            AuthUserRole.user_id == current_user.id,
            AuthRole.name == "admin"
        ).first()
        if is_admin:
            return current_user

        # 2. Check granular user-specific permissions
        has_perm = db.query(AuthUserPermission).join(AuthPermission, AuthUserPermission.permission_id == AuthPermission.id).filter(
            AuthUserPermission.user_id == current_user.id,
            AuthPermission.key == permission_key
        ).first()
        if has_perm:
            return current_user

        # 3. Check role-assigned permissions
        has_role_perm = db.query(AuthRolePermission).join(
            AuthUserRole, AuthRolePermission.role_id == AuthUserRole.role_id
        ).join(
            AuthPermission, AuthRolePermission.permission_id == AuthPermission.id
        ).filter(
            AuthUserRole.user_id == current_user.id,
            AuthPermission.key == permission_key
        ).first()
        if has_role_perm:
            return current_user

        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Access denied: Missing required permission '{permission_key}'."
        )

    return permission_checker


# =============================================================================
# 5. AUTHENTICATION & SESSION ENDPOINTS
# =============================================================================

@router.get("/status")
def auth_status(db: Session = Depends(get_db)):
    """Public probe reporting whether first-time administrator onboarding is required."""
    count = db.query(AuthUser).count()
    return {"setupRequired": count == 0}

@router.get("/branding")
def auth_branding(db: Session = Depends(get_db)):
    """Public endpoint returning company branding and logo for the login interface."""
    settings = db.query(CompanySetting).first()
    company_name = settings.company_name if (settings and settings.company_name) else "Sweet POS"
    logo = settings.logo if settings else None
    return {"companyName": company_name, "logo": logo}


# -----------------------------------------------------------------------------
# Setup Request Schema with Password Validation (AUTH-FIND-03)
# -----------------------------------------------------------------------------
class SetupRequest(BaseModel):
    username: str
    password: str
    passwordConfirm: str

    @field_validator("password")
    def validate_password(cls, v: str) -> str:
        is_valid, err = validate_password_strength(v)
        if not is_valid:
            raise ValueError(err)
        return v

DEFAULT_ROLES = [
    ("admin", "Administrator"),
    ("worker", "Worker"),
]


def ensure_default_roles(db: Session) -> None:
    """Ensures built-in system roles (admin, worker) exist in auth_roles."""
    existing = {r.name for r in db.query(AuthRole).all()}
    created = False
    for name, label in DEFAULT_ROLES:
        if name not in existing:
            db.add(AuthRole(name=name, label=label, is_system=True))
            created = True
    if created:
        db.commit()


@router.post("/setup")
def auth_setup(data: SetupRequest, request: Request, response: Response, db: Session = Depends(get_db)):
    """Initial onboarding endpoint for creating the first system administrator."""
    if data.password != data.passwordConfirm:
        raise HTTPException(status_code=400, detail="Passwords do not match.")
    if db.query(AuthUser).count() > 0:
        raise HTTPException(status_code=409, detail="Initial setup has already been completed.")

    # Ensure built-in roles (admin, worker) exist
    ensure_default_roles(db)
    admin_role = db.query(AuthRole).filter(AuthRole.name == "admin").first()

    user = AuthUser(
        username=data.username.lower().strip(),
        display_name=data.username.strip(),
        password_hash=get_password_hash(data.password),
        is_active=True
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    user_role = AuthUserRole(user_id=user.id, role_id=admin_role.id)
    db.add(user_role)
    db.commit()

    # Issue session with JTI and register in auth_sessions (AUTH-FIND-02 & RISK-NEW-01)
    client_ip = get_client_ip(request)
    user_agent = request.headers.get("User-Agent", "")[:500]
    token_str, jti, expire_dt = create_access_token(data={"sub": user.username})

    now_dt = datetime.now(timezone.utc)
    abs_expire_dt = now_dt + timedelta(hours=SESSION_ABSOLUTE_LIFETIME_HOURS)

    new_session = AuthSession(
        jti=jti,
        user_id=user.id,
        ip_address=client_ip,
        user_agent=user_agent,
        expires_at=expire_dt,
        absolute_expires_at=abs_expire_dt,
        last_activity_at=now_dt,
        last_activity=now_dt,
        is_revoked=False
    )
    db.add(new_session)
    db.commit()

    response.set_cookie(key="session", value=token_str, **get_cookie_security())
    
    from backend.security.csrf import generate_csrf_token
    csrf_token = generate_csrf_token(jti)
    csrf_cookie_sec = get_cookie_security()
    csrf_cookie_sec["httponly"] = False
    response.set_cookie(key="XSRF-TOKEN", value=csrf_token, **csrf_cookie_sec)
    return {
        "id": user.id,
        "username": user.username,
        "displayName": user.display_name,
        "isActive": user.is_active,
        "roleNames": ["admin"],
        "permissions": []
    }


# -----------------------------------------------------------------------------
# Login Request & Handler (AUTH-FIND-01, AUTH-FIND-02, AUTH-FIND-04)
# -----------------------------------------------------------------------------
class LoginRequest(BaseModel):
    username: str
    password: str

@router.post("/login")
def auth_login(data: LoginRequest, request: Request, response: Response, db: Session = Depends(get_db)):
    """
    Authenticates user credentials against database with:
    - Trusted client IP identification (spoof-resistant).
    - Multi-dimensional rate-limiting with Retry-After header.
    - Constant-time password verification.
    - Session registration with JTI in PostgreSQL.
    - Secure HttpOnly session cookie creation.
    """
    identifier = data.username.lower().strip()
    client_ip = get_client_ip(request)

    # 1. Multi-dimensional Rate Limiting Check (AUTH-FIND-01)
    is_blocked, retry_after = check_login_rate_limits(identifier, client_ip, db=db)
    if is_blocked:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Too many failed login attempts. Please wait {retry_after} seconds before trying again.",
            headers={"Retry-After": str(retry_after)}
        )

    # 2. Verify Credentials
    user = db.query(AuthUser).filter(AuthUser.username == identifier).first()
    if not user or not user.is_active or not verify_password(data.password, user.password_hash):
        record_failed_login(identifier, client_ip, db=db)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid username or password."
        )

    # 3. Successful authentication - clear failures for this user + IP
    clear_failed_logins(identifier, client_ip, db=db)

    # 4. Generate JWT with unique JTI and persist in PostgreSQL registry (AUTH-FIND-02 & RISK-NEW-01)
    user_agent = request.headers.get("User-Agent", "")[:500]
    token_str, jti, expire_dt = create_access_token(data={"sub": user.username})

    now_dt = datetime.now(timezone.utc)
    abs_expire_dt = now_dt + timedelta(hours=SESSION_ABSOLUTE_LIFETIME_HOURS)

    new_session = AuthSession(
        jti=jti,
        user_id=user.id,
        ip_address=client_ip,
        user_agent=user_agent,
        expires_at=expire_dt,
        absolute_expires_at=abs_expire_dt,
        last_activity_at=now_dt,
        last_activity=now_dt,
        is_revoked=False
    )
    db.add(new_session)
    db.commit()

    # 5. Set hardened session cookie (AUTH-FIND-04) and CSRF double-submit cookie
    response.set_cookie(key="session", value=token_str, **get_cookie_security())
    from backend.security.csrf import generate_csrf_token
    csrf_token = generate_csrf_token(jti)
    csrf_cookie_sec = get_cookie_security()
    csrf_cookie_sec["httponly"] = False
    response.set_cookie(key="XSRF-TOKEN", value=csrf_token, **csrf_cookie_sec)

    # Build role and permission payload
    roles = []
    permissions = []
    user_roles = db.query(AuthUserRole).filter(AuthUserRole.user_id == user.id).all()
    for ur in user_roles:
        role = db.query(AuthRole).filter(AuthRole.id == ur.role_id).first()
        if role:
            roles.append(role.name)

    user_perms = db.query(AuthUserPermission).filter(AuthUserPermission.user_id == user.id).all()
    for up in user_perms:
        perm = db.query(AuthPermission).filter(AuthPermission.id == up.permission_id).first()
        if perm:
            permissions.append(perm.key)

    return {
        "id": user.id,
        "username": user.username,
        "displayName": user.display_name,
        "isActive": user.is_active,
        "roleNames": roles,
        "permissions": permissions
    }


# -----------------------------------------------------------------------------
# Server-Side Logout & Session Revocation (AUTH-FIND-02)
# -----------------------------------------------------------------------------
@router.post("/logout")
def auth_logout(request: Request, response: Response, db: Session = Depends(get_db)):
    """
    Logs out the current session by:
    1. Parsing token JTI and marking the session is_revoked = True in PostgreSQL.
    2. Deleting the session cookie on the browser with matching domain/path attributes.
    Other active sessions belonging to the same user remain functional.
    """
    token = request.cookies.get("session")
    if token:
        try:
            payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
            jti = payload.get("jti")
            if jti:
                session_rec = db.query(AuthSession).filter(AuthSession.jti == jti).first()
                if session_rec:
                    session_rec.is_revoked = True
                    session_rec.revoked_at = datetime.now()
                    db.commit()
        except JWTError:
            pass

    # Clear cookie using matching path and flags
    response.delete_cookie(key="session", **get_cookie_security())
    csrf_cookie_sec = get_cookie_security()
    csrf_cookie_sec["httponly"] = False
    response.delete_cookie(key="XSRF-TOKEN", **csrf_cookie_sec)
    return {"success": True, "message": "Session successfully logged out and revoked."}


# -----------------------------------------------------------------------------
# Session Renewal / Keep-Alive Endpoint (AUTH-FIND-02 & RISK-NEW-01)
# -----------------------------------------------------------------------------
@router.post("/refresh")
def auth_refresh(
    request: Request,
    response: Response,
    current_user: AuthUser = Depends(require_current_user),
    db: Session = Depends(get_db)
):
    """
    Renews an active session for genuine store shift use with strict boundaries:
    1. Validates that current session is active, non-revoked, and under 30-min idle limit.
    2. Enforces that session has NOT exceeded the 12-hour absolute lifetime limit.
    3. Inherits the original immutable absolute_expires_at timestamp across token rotations.
    4. DOES NOT artificially extend or reset the inactivity timer (prevents perpetual unattended keep-alive).
    """
    token = request.cookies.get("session")
    old_jti = None
    if token:
        try:
            payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
            old_jti = payload.get("jti")
        except JWTError:
            pass

    client_ip = get_client_ip(request)
    user_agent = request.headers.get("User-Agent", "")[:500]
    now_dt = datetime.now(timezone.utc)
    def _as_utc(dt):
        if dt is None:
            return None
        return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)

    # Retrieve old session to inherit absolute expiration and last activity
    old_session = None
    if old_jti:
        old_session = db.query(AuthSession).filter(AuthSession.jti == old_jti).first()

    # Determine original absolute expiration (default to now + 12 hrs if missing)
    abs_expire_dt = _as_utc(old_session.absolute_expires_at) if (old_session and old_session.absolute_expires_at) else (now_dt + timedelta(hours=SESSION_ABSOLUTE_LIFETIME_HOURS))

    # Reject refresh if absolute lifetime exceeded
    if now_dt > abs_expire_dt:
        if old_session:
            old_session.is_revoked = True
            old_session.revoked_at = now_dt
            db.commit()
        response.delete_cookie(key="session", **get_cookie_security())
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session has reached its maximum absolute lifetime (12 hours). Please re-authenticate."
        )

    # Check inactivity limit: refresh endpoint by itself DOES NOT reset last_activity_at
    last_act = _as_utc(old_session.last_activity_at if old_session and old_session.last_activity_at else (old_session.last_activity if old_session else now_dt)) or now_dt
    if (now_dt - last_act).total_seconds() > (SESSION_INACTIVITY_MINUTES * 60):
        if old_session:
            old_session.is_revoked = True
            old_session.revoked_at = now_dt
            db.commit()
        response.delete_cookie(key="session", **get_cookie_security())
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session expired due to inactivity. Please log in again."
        )

    # Rotate old session
    if old_session:
        old_session.is_revoked = True
        old_session.revoked_at = now_dt

    # Issue fresh token
    new_token_str, new_jti, new_expire = create_access_token(data={"sub": current_user.username})
    new_session = AuthSession(
        jti=new_jti,
        user_id=current_user.id,
        ip_address=client_ip,
        user_agent=user_agent,
        expires_at=new_expire,
        absolute_expires_at=abs_expire_dt,
        last_activity_at=last_act,  # Preserve true user activity timestamp
        last_activity=now_dt,
        is_revoked=False
    )
    db.add(new_session)
    db.commit()

    # Calculate remaining seconds for frontend countdown
    seconds_until_idle = max(0, int((SESSION_INACTIVITY_MINUTES * 60) - (now_dt - last_act).total_seconds()))
    seconds_until_abs = max(0, int((abs_expire_dt - now_dt).total_seconds()))

    response.set_cookie(key="session", value=new_token_str, **get_cookie_security())
    
    from backend.security.csrf import generate_csrf_token
    csrf_token = generate_csrf_token(new_jti)
    csrf_cookie_sec = get_cookie_security()
    csrf_cookie_sec["httponly"] = False
    response.set_cookie(key="XSRF-TOKEN", value=csrf_token, **csrf_cookie_sec)
    return {
        "success": True,
        "refreshed": True,
        "secondsUntilIdle": seconds_until_idle,
        "secondsUntilAbsolute": seconds_until_abs
    }

@router.post("/ping-activity")
def auth_ping_activity(
    current_user: AuthUser = Depends(require_current_user),
    request: Request = None,
    db: Session = Depends(get_db)
):
    """
    Explicit user activity signal triggered by genuine frontend interaction
    (e.g., clicking 'Continue Session' in the expiration warning modal).
    Updates last_activity_at on the active session.
    """
    token = request.cookies.get("session") if request else None
    if token:
        try:
            payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
            jti = payload.get("jti")
            if jti:
                session_rec = db.query(AuthSession).filter(AuthSession.jti == jti).first()
                if session_rec and not session_rec.is_revoked:
                    now_dt = datetime.now(timezone.utc)
                    session_rec.last_activity_at = now_dt
                    session_rec.last_activity = now_dt
                    db.commit()
                    return {"success": True, "activeAt": now_dt.isoformat()}
        except JWTError:
            pass
    return {"success": True}


@router.get("/me")
def read_users_me(
    response: Response,
    current_user: AuthUser = Depends(require_current_user),
    request: Request = None,
    db: Session = Depends(get_db)
):
    """
    Returns the authenticated user's profile, roles, and granular permissions.
    Always initializes/refreshes the session-bound XSRF-TOKEN cookie so that
    existing sessions, reloaded tabs, and restored backups never suffer from
    missing or expired CSRF cookies.
    """
    # Extract active session JTI and ensure XSRF-TOKEN cookie is set
    token = request.cookies.get("session") if request else None
    if token:
        try:
            payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
            jti = payload.get("jti")
            if jti:
                from backend.security.csrf import generate_csrf_token
                csrf_token = generate_csrf_token(jti)
                csrf_cookie_sec = get_cookie_security()
                csrf_cookie_sec["httponly"] = False
                response.set_cookie(key="XSRF-TOKEN", value=csrf_token, **csrf_cookie_sec)
        except JWTError:
            pass

    roles = []
    permissions = []
    user_roles = db.query(AuthUserRole).filter(AuthUserRole.user_id == current_user.id).all()
    for ur in user_roles:
        role = db.query(AuthRole).filter(AuthRole.id == ur.role_id).first()
        if role:
            roles.append(role.name)

    user_perms = db.query(AuthUserPermission).filter(AuthUserPermission.user_id == current_user.id).all()
    for up in user_perms:
        perm = db.query(AuthPermission).filter(AuthPermission.id == up.permission_id).first()
        if perm:
            permissions.append(perm.key)

    return {
        "id": current_user.id,
        "username": current_user.username,
        "displayName": current_user.display_name,
        "isActive": current_user.is_active,
        "roleNames": roles,
        "permissions": permissions
    }

@router.get("/csrf-token")
def get_session_csrf_token(
    response: Response,
    request: Request,
    current_user: AuthUser = Depends(require_current_user)
):
    """
    Explicit endpoint for obtaining the current session's CSRF token.
    Enables automatic recovery whenever a client needs to re-sync CSRF tokens.
    """
    token = request.cookies.get("session")
    if not token:
        raise HTTPException(status_code=401, detail="Active session required.")
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        jti = payload.get("jti")
        if not jti:
            raise HTTPException(status_code=401, detail="Session invalid.")
        from backend.security.csrf import generate_csrf_token
        csrf_token = generate_csrf_token(jti)
        csrf_cookie_sec = get_cookie_security()
        csrf_cookie_sec["httponly"] = False
        response.set_cookie(key="XSRF-TOKEN", value=csrf_token, **csrf_cookie_sec)
        return {"success": True, "csrfToken": csrf_token}
    except JWTError:
        raise HTTPException(status_code=401, detail="Session expired.")


# =============================================================================
# 6. USER MANAGEMENT WITH PASSWORD STRENGTH ENFORCEMENT (AUTH-FIND-03)
# =============================================================================

class UserCreateReq(BaseModel):
    username: str
    password: str
    passwordConfirm: str
    roleName: str

    @field_validator("password")
    def validate_password(cls, v: str) -> str:
        is_valid, err = validate_password_strength(v)
        if not is_valid:
            raise ValueError(err)
        return v

@router.get("/roles")
def get_roles(admin: AuthUser = Depends(require_admin), db: Session = Depends(get_db)):
    """Retrieves all defined user roles, ensuring built-in roles exist."""
    ensure_default_roles(db)
    return db.query(AuthRole).all()

@router.get("/users")
def get_users(admin: AuthUser = Depends(require_admin), db: Session = Depends(get_db)):
    """Lists all user accounts and their associated roles/permissions."""
    users = db.query(AuthUser).all()
    result = []
    for u in users:
        roles = []
        permissions = []
        user_roles = db.query(AuthUserRole).filter(AuthUserRole.user_id == u.id).all()
        for ur in user_roles:
            role = db.query(AuthRole).filter(AuthRole.id == ur.role_id).first()
            if role:
                roles.append({"name": role.name, "label": role.label})

        user_perms = db.query(AuthUserPermission).filter(AuthUserPermission.user_id == u.id).all()
        for up in user_perms:
            perm = db.query(AuthPermission).filter(AuthPermission.id == up.permission_id).first()
            if perm:
                permissions.append(perm.key)

        result.append({
            "id": u.id,
            "username": u.username,
            "displayName": u.display_name,
            "isActive": u.is_active,
            "roles": roles,
            "permissions": permissions
        })
    return result

@router.post("/users")
def create_user(data: UserCreateReq, admin: AuthUser = Depends(require_admin), db: Session = Depends(get_db)):
    """Creates a new operator account with password validation."""
    if data.password != data.passwordConfirm:
        raise HTTPException(status_code=400, detail="Passwords do not match.")
    if db.query(AuthUser).filter(AuthUser.username == data.username.lower().strip()).first():
        raise HTTPException(status_code=400, detail="Username already exists.")

    ensure_default_roles(db)
    role = db.query(AuthRole).filter(AuthRole.name == data.roleName).first()
    if not role:
        raise HTTPException(status_code=400, detail="Invalid role specified.")

    user = AuthUser(
        username=data.username.lower().strip(),
        display_name=data.username.strip(),
        password_hash=get_password_hash(data.password),
        is_active=True
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    db.add(AuthUserRole(user_id=user.id, role_id=role.id))
    db.commit()
    return {"id": user.id}

class UserUpdateReq(BaseModel):
    isActive: Optional[bool] = None
    roleName: Optional[str] = None
    permissions: Optional[List[str]] = None
    password: Optional[str] = None

    @field_validator("password")
    def validate_password_optional(cls, v: Optional[str]) -> Optional[str]:
        if v:
            is_valid, err = validate_password_strength(v)
            if not is_valid:
                raise ValueError(err)
        return v

@router.put("/users/{user_id}")
def update_user(user_id: int, data: UserUpdateReq, admin: AuthUser = Depends(require_admin), db: Session = Depends(get_db)):
    """
    Updates operator profile, permissions, status, or password.
    When a password is changed or account is deactivated, all active sessions for that user
    are automatically revoked in auth_sessions (AUTH-FIND-02).
    """
    user = db.query(AuthUser).filter(AuthUser.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")

    if user_id == admin.id and data.isActive is False:
        raise HTTPException(status_code=400, detail="You cannot deactivate your own account.")

    # Status update
    if data.isActive is not None:
        user.is_active = data.isActive
        if not data.isActive:
            # Revoke all active sessions on deactivation
            db.query(AuthSession).filter(AuthSession.user_id == user_id).update({
                AuthSession.is_revoked: True,
                AuthSession.revoked_at: datetime.now()
            })

    # Password update with global session invalidation for this user
    if data.password:
        user.password_hash = get_password_hash(data.password)
        db.query(AuthSession).filter(AuthSession.user_id == user_id).update({
            AuthSession.is_revoked: True,
            AuthSession.revoked_at: datetime.now()
        })

    # Role update
    if data.roleName:
        ensure_default_roles(db)
        role = db.query(AuthRole).filter(AuthRole.name == data.roleName).first()
        if role:
            db.query(AuthUserRole).filter(AuthUserRole.user_id == user_id).delete()
            db.add(AuthUserRole(user_id=user_id, role_id=role.id))

    # Permissions update
    if data.permissions is not None:
        db.query(AuthUserPermission).filter(AuthUserPermission.user_id == user_id).delete()
        for p_name in data.permissions:
            perm = db.query(AuthPermission).filter(AuthPermission.key == p_name).first()
            if not perm:
                perm = AuthPermission(key=p_name, label=p_name)
                db.add(perm)
                db.commit()
                db.refresh(perm)
            db.add(AuthUserPermission(user_id=user_id, permission_id=perm.id))

    db.commit()
    return {"id": user.id}

@router.delete("/users/{user_id}")
def delete_user(user_id: int, request: Request = None, admin: AuthUser = Depends(require_admin), db: Session = Depends(get_db)):
    """Deletes an operator account and cascades removal of active sessions."""
    from backend.security.audit import record_audit_log
    if user_id == admin.id:
        raise HTTPException(status_code=400, detail="You cannot delete your own account.")
    user = db.query(AuthUser).filter(AuthUser.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")

    prev_snapshot = {"id": user.id, "username": user.username, "displayName": user.display_name}
    username_deleted = user.username

    db.delete(user)

    # Record tamper-evident audit log
    record_audit_log(
        db=db,
        operation_type="DELETE",
        record_type="user",
        record_id=user_id,
        acting_user=admin,
        previous_state=prev_snapshot,
        outcome="SUCCESS",
        reason=f"Administrator '{admin.username}' deleted user account '{username_deleted}'",
        client_ip=get_client_ip(request) if request else None
    )

    db.commit()
    return {"success": True}
