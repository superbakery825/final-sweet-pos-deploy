"""
CSRF Defense-in-Depth Protection Module
========================================
Implements cryptographic session-bound Double-Submit / Synchronizer Token Pattern:
- CSRF token is cryptographically derived from HMAC-SHA256(session_secret, session_jti).
- Issued to the client via an accessible cookie 'XSRF-TOKEN' and returned in auth responses.
- Verified on state-changing requests (POST, PUT, PATCH, DELETE).
- Client must provide matching token in the 'X-CSRF-Token' or 'X-XSRF-Token' request header.
- Token is bound directly to the authenticated user's active session JTI.
- Replay across different user sessions or forgery without the secret is cryptographically impossible.
"""

import hmac
import hashlib
import os
from typing import Optional, Tuple
from fastapi import Request, HTTPException, status
from ..utils import SECRET_KEY

CSRF_SECRET = os.getenv("CSRF_SECRET", SECRET_KEY)

def generate_csrf_token(jti: str) -> str:
    """
    Generates a cryptographically strong, session-bound CSRF token
    derived from the user's active session JTI and server secret.
    """
    msg = f"pos-csrf:{jti}".encode("utf-8")
    sig = hmac.new(CSRF_SECRET.encode("utf-8"), msg, hashlib.sha256).hexdigest()
    return f"{jti}.{sig}"

def verify_csrf_token(token: str, active_jti: str) -> bool:
    """
    Validates that the provided CSRF token matches the authenticated session's JTI
    and carries a valid cryptographic signature. Constant-time comparison prevents timing attacks.
    """
    if not token or not active_jti:
        return False
    try:
        parts = token.split(".", 1)
        if len(parts) != 2:
            return False
        token_jti, token_sig = parts
        if token_jti != active_jti:
            return False
        expected_token = generate_csrf_token(active_jti)
        return hmac.compare_digest(token, expected_token)
    except Exception:
        return False
