"""
Sweet POS - Primary Backend ASGI Application Entry Point
=========================================================
Technology Stack: Python 3.12, FastAPI 0.110, SQLAlchemy 2.0, PostgreSQL

This module initializes the FastAPI application instance, configures defense-in-depth
HTTP security headers, enforces strict CORS policies, registers domain-specific API
routers with role-based access control dependencies, and provides health-check probes
for process supervisors (e.g., Gunicorn, Systemd, Nginx, or Docker).
"""

import os
import time
from collections import defaultdict
from threading import Lock
from typing import Callable, Dict, List
from dotenv import load_dotenv
from fastapi import FastAPI, Depends, Request, HTTPException, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse

# Internal Database & Authentication Dependencies
from .database import engine, Base, SessionLocal
from .api.auth import require_current_user

# Domain API Routers
from .api import (
    auth,
    inventory,
    people,
    transactions,
    company_settings,
    banking_finance,
    expenses,
    held_transactions,
    returns,
    notifications_reports,
    transliteration,
    backup,
)

# -----------------------------------------------------------------------------
# 1. ENVIRONMENT & DATABASE INITIALIZATION
# -----------------------------------------------------------------------------
load_dotenv()

# Determine environment mode (production vs development/test)
ENV_MODE = (os.getenv("ENVIRONMENT") or "development").strip().lower()
IS_PRODUCTION = ENV_MODE in ("production", "prod")

from contextlib import asynccontextmanager
import logging
_startup_logger = logging.getLogger("sweetpos.startup")

@asynccontextmanager
async def lifespan(app: FastAPI):
    """Read-only startup verification: checks DB connectivity and Alembic revision without running DDL."""
    from sqlalchemy import text as _sa_text
    try:
        with engine.connect() as _conn:
            rev = _conn.execute(_sa_text("SELECT version_num FROM alembic_version LIMIT 1")).scalar()
            _startup_logger.info("Database connected; alembic_version=%s", rev)
    except Exception as exc:
        _startup_logger.warning("Startup DB connectivity/alembic check failed: %s", exc)
    yield

# Primary FastAPI Application Instance
# In production, Swagger UI, ReDoc, and raw OpenAPI specifications are disabled to prevent API surface exposure (ISSUE-02)
app = FastAPI(
    title="Sweet POS API",
    description="Enterprise Point of Sale & Retail Management Backend Service",
    version="1.0.0",
    docs_url=None if IS_PRODUCTION else "/docs",
    redoc_url=None if IS_PRODUCTION else "/redoc",
    openapi_url=None if IS_PRODUCTION else "/openapi.json",
    lifespan=lifespan,
)

# Compress JSON/text responses >= 500 bytes to cut transfer size over high-RTT links
app.add_middleware(GZipMiddleware, minimum_size=500)

# -----------------------------------------------------------------------------
# 2. REQUEST BODY SIZE LIMITATION & RATE LIMITING MIDDLEWARE
# -----------------------------------------------------------------------------
MAX_REQUEST_BODY_SIZE = 15 * 1024 * 1024  # 15 MB standard payload size
MAX_BACKUP_UPLOAD_SIZE = int(os.getenv("MAX_BACKUP_UPLOAD_SIZE_MB", "100")) * 1024 * 1024 # 100 MB for backups

@app.middleware("http")
async def limit_request_body_size(request: Request, call_next: Callable) -> Response:
    """
    Enforces application-level payload size limits to protect against memory exhaustion
    and denial of service attacks via oversized request bodies.
    Allows extended limits specifically for database backup uploads.
    """
    content_length = request.headers.get("content-length")
    if content_length:
        try:
            path = request.url.path
            allowed_max = MAX_BACKUP_UPLOAD_SIZE if path.startswith("/api/backup/") else MAX_REQUEST_BODY_SIZE
            if int(content_length) > allowed_max:
                limit_mb = allowed_max // (1024 * 1024)
                return Response(
                    content=f'{{"detail": "Payload too large. Maximum allowed request body size is {limit_mb} MB."}}',
                    status_code=413,
                    media_type="application/json"
                )
        except (ValueError, TypeError):
            pass
    return await call_next(request)

@app.middleware("http")
async def maintenance_mode_middleware(request: Request, call_next: Callable) -> Response:
    """
    Enforces cross-worker maintenance mode during active database restoration.
    Blocks client mutation operations (POST/PUT/DELETE/PATCH) with HTTP 503
    while allowing backup, auth, and read-only inspection traffic.
    """
    from starlette.concurrency import run_in_threadpool
    raw_path = request.scope.get("path", request.url.path)
    path = raw_path.rstrip("/") or "/"
    method = request.method.upper()

    # Allow non-mutating GET/OPTIONS and essential backup/auth endpoints
    if method not in ("POST", "PUT", "DELETE", "PATCH") or path.startswith(("/api/backup", "/api/auth", "/health")):
        return await call_next(request)

    # Check maintenance mode indicator off the event loop
    try:
        from starlette.concurrency import run_in_threadpool
        from backend.services.backup_restore_service import check_maintenance_mode
        from backend.database import SessionLocal

        def _check_maint():
            db = SessionLocal()
            try:
                return check_maintenance_mode(db)
            finally:
                db.close()

        is_maint, _ = await run_in_threadpool(_check_maint)
        if is_maint:
            return Response(
                content='{"detail": "Database restoration is currently in progress. Please wait until maintenance is completed before continuing POS operations."}',
                status_code=503,
                media_type="application/json"
            )
    except Exception:
        pass

    return await call_next(request)

# -----------------------------------------------------------------------------
# 2. APPLICATION SECURITY MIDDLEWARE (RATE LIMITING, CSRF, GRANULAR RBAC)
# -----------------------------------------------------------------------------

from .security.csrf import verify_csrf_token
from .security.rate_limiter import check_financial_rate_limit, check_urdu_rate_limit
from .security.permissions import resolve_required_permission, verify_user_has_permission
from .api.auth import get_client_ip
import jwt
from jwt import PyJWTError as JWTError
from .utils import SECRET_KEY, ALGORITHM
from .models import AuthSession, AuthUser

@app.middleware("http")
async def security_guard_middleware(request: Request, call_next: Callable) -> Response:
    """
    Unified, defense-in-depth security middleware enforcing:
    1. Granular permission authorization across all API routes (TASK 1).
    2. Cryptographic session-bound CSRF token validation on state-changing requests (TASK 2).
    3. Multi-dimensional, user-keyed financial rate limiting protecting shared-IP cashiers (TASK 3).
    """
    from starlette.concurrency import run_in_threadpool
    raw_path = request.scope.get("path", request.url.path)
    path = raw_path.rstrip("/") or "/"
    method = request.method.upper()

    # Pass non-API static/health assets directly
    if not path.startswith("/api"):
        return await call_next(request)

    # Health, branding, status, and transliteration are intentionally public
    is_public = path in ("/api", "/api/health", "/api/auth/status", "/api/auth/branding", "/api/auth/login", "/api/auth/setup") or path.startswith("/api/transliterate-urdu")

    # 1. Rate Limiting for Public Urdu Transliteration (offloaded from event loop)
    if path.startswith("/api/transliterate-urdu"):
        client_ip = get_client_ip(request)
        is_blocked, retry_after = await run_in_threadpool(check_urdu_rate_limit, client_ip)
        if is_blocked:
            return Response(
                content=f'{{"detail": "Rate limit exceeded. Maximum 45 requests per minute allowed. Retry after {retry_after} seconds."}}',
                status_code=429,
                media_type="application/json",
                headers={"Retry-After": str(retry_after)}
            )
        return await call_next(request)

    # 2. Extract JWT claims and determine required permission upfront
    token = request.cookies.get("session")
    active_jti = None
    jwt_username = None

    if token:
        try:
            payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
            jwt_username = payload.get("sub")
            active_jti = payload.get("jti")
        except JWTError:
            pass

    is_auth_self_service = path in (
        "/api/auth/me",
        "/api/auth/logout",
        "/api/auth/refresh",
        "/api/auth/ping-activity",
        "/api/auth/csrf-token",
    )
    required_perm = None
    if not is_public and not is_auth_self_service and path.startswith("/api/"):
        required_perm = resolve_required_permission(method, path)

    # Single offloaded DB checkout for session verification + granular permission check
    auth_user_id = None
    has_perm = True
    if jwt_username and active_jti:
        def _verify_session_and_perm():
            with SessionLocal() as db:
                session_rec = db.query(AuthSession).filter(
                    AuthSession.jti == active_jti,
                    AuthSession.is_revoked == False
                ).first()
                if not session_rec:
                    return None, False
                u = db.query(AuthUser).filter(
                    AuthUser.id == session_rec.user_id,
                    AuthUser.is_active == True
                ).first()
                if not u:
                    return None, False
                perm_ok = True
                if required_perm:
                    perm_ok = verify_user_has_permission(u, required_perm, db)
                return u.id, perm_ok

        auth_user_id, has_perm = await run_in_threadpool(_verify_session_and_perm)

    # 3. CSRF Protection for State-Changing Requests (POST, PUT, PATCH, DELETE)
    # Login, setup, status, branding, logout, and csrf-token retrieval are exempt (logout must work even on expired cookies)
    is_csrf_exempt = path in ("/api/auth/login", "/api/auth/setup", "/api/auth/status", "/api/auth/branding", "/api/auth/csrf-token", "/api/auth/logout") or path.startswith("/api/transliterate-urdu")
    if path == "/api/auth/refresh" and not active_jti:
        is_csrf_exempt = True

    if method in ("POST", "PUT", "PATCH", "DELETE") and not is_csrf_exempt:
        # If request has a session cookie, verify session-bound CSRF token
        if token:
            csrf_header = request.headers.get("X-CSRF-Token") or request.headers.get("X-XSRF-Token")
            if not csrf_header or not active_jti or not verify_csrf_token(csrf_header, active_jti):
                return Response(
                    content='{"detail": "CSRF validation failed: Missing, invalid, or expired session-bound CSRF token."}',
                    status_code=403,
                    media_type="application/json"
                )

    # 4. Granular Permission Enforcement (Fail-Closed)
    if required_perm:
        if auth_user_id is None:
            return Response(
                content='{"detail": "Authentication required. Active session required."}',
                status_code=401,
                media_type="application/json"
            )
        if not has_perm:
            return Response(
                content=f'{{"detail": "Access denied: Missing required permission \'{required_perm}\'."}}',
                status_code=403,
                media_type="application/json"
            )

    # 5. User-Keyed Financial Rate Limiting (TASK 3, offloaded from event loop)
    # Covers sensitive mutations: Sales, Purchases, Held transactions, Returns, Payments, Expenses
    is_financial_mutation = method in ("POST", "PUT", "DELETE") and (
        path.startswith(("/api/sales", "/api/purchases", "/api/held-sales", "/api/held-purchases", "/api/sale-returns", "/api/purchase-returns", "/api/finance/payments", "/api/expenses", "/api/finance/transfers", "/api/finance/journal"))
    )
    if is_financial_mutation:
        client_ip = get_client_ip(request)
        is_blocked, retry_after, reason = await run_in_threadpool(check_financial_rate_limit, auth_user_id, client_ip)
        if is_blocked:
            return Response(
                content=f'{{"detail": "{reason}"}}',
                status_code=429,
                media_type="application/json",
                headers={"Retry-After": str(retry_after)}
            )

    return await call_next(request)

# -----------------------------------------------------------------------------
# 3. SECURITY HEADERS MIDDLEWARE
# -----------------------------------------------------------------------------
@app.middleware("http")
async def add_security_headers(request: Request, call_next: Callable) -> Response:
    """
    Applies security-hardening response headers to every incoming HTTP request.
    Protects against MIME-type sniffing, clickjacking, cross-site scripting (XSS),
    and unauthorized frame embeddings.
    """
    response: Response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["X-XSS-Protection"] = "1; mode=block"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; "
        "script-src 'self'; "
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
        "font-src 'self' data: https://fonts.gstatic.com; "
        "img-src 'self' data: blob:; "
        "connect-src 'self' ws: wss:; "
        "frame-ancestors 'none'; "
        "object-src 'none';"
    )
    return response

# -----------------------------------------------------------------------------
# 3. CROSS-ORIGIN RESOURCE SHARING (CORS) CONFIGURATION
# -----------------------------------------------------------------------------
# Strict origin parsing from environment variables to allow trusted clients.
# In production, wildcard origins are prohibited and ALLOWED_ORIGINS must be set.
default_dev_origins = "http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173,http://127.0.0.1:5173,http://localhost:8000,http://127.0.0.1:8000"
allowed_origins_env = os.getenv("ALLOWED_ORIGINS")

if IS_PRODUCTION:
    if not allowed_origins_env or not allowed_origins_env.strip() or allowed_origins_env.strip() == "*":
        raise RuntimeError(
            "FATAL: Insecure or missing ALLOWED_ORIGINS in production mode. "
            "Explicit trusted domain origins (e.g. https://pos.yourdomain.com) must be configured."
        )
    allowed_origins = [origin.strip() for origin in allowed_origins_env.split(",") if origin.strip() and origin.strip() != "*"]
else:
    raw = allowed_origins_env if allowed_origins_env and allowed_origins_env.strip() else default_dev_origins
    allowed_origins = [origin.strip() for origin in raw.split(",") if origin.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization", "X-CSRF-Token", "X-XSRF-Token", "X-Idempotency-Key", "Accept", "Origin", "X-Requested-With"],
)

# -----------------------------------------------------------------------------
# 4. ROUTER REGISTRATION
# -----------------------------------------------------------------------------
# Authentication Router: Handles user logins, logouts, and token verification
app.include_router(auth.router, prefix="/api")

# Protected Business Logic Routers: Require an active, authenticated user token
app.include_router(inventory.router, prefix="/api", dependencies=[Depends(require_current_user)])
app.include_router(people.router, prefix="/api", dependencies=[Depends(require_current_user)])
app.include_router(transactions.router, prefix="/api", dependencies=[Depends(require_current_user)])
app.include_router(company_settings.router, prefix="/api", dependencies=[Depends(require_current_user)])
app.include_router(banking_finance.router, prefix="/api", dependencies=[Depends(require_current_user)])
app.include_router(expenses.router, prefix="/api", dependencies=[Depends(require_current_user)])
app.include_router(held_transactions.router, prefix="/api", dependencies=[Depends(require_current_user)])
app.include_router(returns.router, prefix="/api", dependencies=[Depends(require_current_user)])
app.include_router(notifications_reports.router, prefix="/api", dependencies=[Depends(require_current_user)])
app.include_router(backup.router, prefix="/api", dependencies=[Depends(require_current_user)])

# Public Utility Routers: Transliteration services (English to Urdu phonetic matching)
app.include_router(transliteration.router)

# -----------------------------------------------------------------------------
# 5. SERVICE HEALTH CHECK & DIAGNOSTIC ENDPOINTS
# -----------------------------------------------------------------------------
@app.get("/health", tags=["Health & Diagnostics"])
@app.get("/api/health", tags=["Health & Diagnostics"])
def health_check():
    """
    Unauthenticated diagnostic probe used by reverse proxies, load balancers,
    and process supervisors to verify application uptime and PostgreSQL connectivity.
    Returns HTTP 503 when database connectivity fails without leaking internal SQL details.
    """
    from fastapi.responses import JSONResponse
    from sqlalchemy import text
    try:
        with SessionLocal() as session:
            session.execute(text("SELECT 1;"))
        return {
            "status": "healthy",
            "database": "healthy",
            "service": "POS Backend API",
        }
    except Exception:
        return JSONResponse(
            status_code=503,
            content={
                "status": "unhealthy",
                "database": "unavailable",
                "service": "POS Backend API",
            },
        )

@app.get("/api", tags=["General"])
def read_root() -> dict:
    """Root API greeting verifying online status."""
    return {"message": "Welcome to Sweet POS API"}

# -----------------------------------------------------------------------------
# 6. STATIC SINGLE-PAGE APPLICATION (SPA) PRODUCTION SERVING
# -----------------------------------------------------------------------------
# When the React frontend is compiled into frontend/dist, FastAPI serves it directly
frontend_dist = os.path.join(os.path.dirname(os.path.dirname(__file__)), "frontend", "dist")

if os.path.isdir(frontend_dist):
    app.mount("/assets", StaticFiles(directory=os.path.join(frontend_dist, "assets")), name="assets")
    
    @app.get("/{catchall:path}", include_in_schema=False)
    def serve_react_app(catchall: str) -> FileResponse:
        """
        Catches all non-API GET requests and returns the compiled index.html
        or requested static asset, supporting HTML5 pushState client-side routing.
        """
        if catchall.startswith("api/") or catchall == "api":
            raise HTTPException(status_code=404, detail="API endpoint not found")
        
        # Explicitly return 404 for disabled API documentation endpoints in production mode (ISSUE-02)
        if IS_PRODUCTION and catchall.rstrip("/") in ("docs", "redoc", "openapi.json"):
            raise HTTPException(status_code=404, detail="Not Found")
        
        from pathlib import Path

        base_dir = Path(frontend_dist).resolve()
        try:
            target = (base_dir / catchall).resolve()
        except (ValueError, OSError):
            raise HTTPException(status_code=400, detail="Invalid path")

        if target.is_relative_to(base_dir) and target.is_file():
            return FileResponse(str(target))

        return FileResponse(str(base_dir / "index.html"))
