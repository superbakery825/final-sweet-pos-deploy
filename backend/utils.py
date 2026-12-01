"""
Cryptographic, Password Validation & Authentication Utilities Module
====================================================================
Provides secure password hashing (Bcrypt 12 rounds), NIST SP 800-63B password
complexity validation, JWT lifecycle generation with JTI tracking, and runtime
validation of SECRET_KEY against insecure placeholders.
"""

import os
import re
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional, Dict, Any, Tuple
from dotenv import load_dotenv
import bcrypt
import jwt

load_dotenv()

# Default development fallback secret placeholder
DEFAULT_DEV_SECRET = "secret-key-for-sweet-pos-system-development-only"

# Set of forbidden, publicly known, or weak secrets that must never be used in production
INSECURE_SECRETS = {
    "dev", "development", "secret", "secretkey", "changeme", "change_me",
    "default", "password", "123456", "b3a4f89d12c5e7b04928e1d530f7819c4d82a176829e0b5f3a2c4e61d8f07b9a",
    DEFAULT_DEV_SECRET.lower()
}

# Locally maintained blacklist of commonly compromised / trivial passwords
COMMON_PASSWORDS = {
    "password", "password123", "password1234",
    "admin12345", "administrator", "sweetpos123", "posadmin123", "welcome1234",
    "qwertyuiop", "letmein12345", "supersecret1", "changeme1234"
}

def validate_secret_key(raw_key: Optional[str]) -> str:
    """
    Validates that the SECRET_KEY environment variable is present, non-empty,
    sufficiently complex (>= 32 characters), and not a known insecure placeholder.
    In production mode, strictly halts startup if an insecure or default key is found.
    """
    env = (os.getenv("ENVIRONMENT") or "development").strip().lower()
    is_production = env in ("production", "prod")

    if is_production:
        if not raw_key or not raw_key.strip() or raw_key.strip() == DEFAULT_DEV_SECRET or raw_key.strip().lower() in INSECURE_SECRETS or len(raw_key.strip()) < 32:
            raise RuntimeError(
                "FATAL: Insecure or default SECRET_KEY detected in production environment. "
                "A strong, random 256-bit secret is required."
            )
        return raw_key.strip()

    # Development / Testing fallback handling
    if not raw_key or not raw_key.strip():
        return DEFAULT_DEV_SECRET

    key = raw_key.strip()
    return key


# -----------------------------------------------------------------------------
# AUTHENTICATION CONSTANTS & CONTEXT
# -----------------------------------------------------------------------------
SECRET_KEY: str = validate_secret_key(os.getenv("SECRET_KEY"))
ALGORITHM: str = "HS256"

# AUTH-FIND-02 & RISK-NEW-01: Session Lifecycle Policies
# Configurable via environment variables with safe security defaults
ACCESS_TOKEN_EXPIRE_MINUTES: int = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "30"))  # 30 min JWT lifetime
SESSION_INACTIVITY_MINUTES: int = int(os.getenv("SESSION_INACTIVITY_MINUTES", "30"))     # 30 min idle limit
SESSION_ABSOLUTE_LIFETIME_HOURS: int = int(os.getenv("SESSION_ABSOLUTE_LIFETIME_HOURS", "12")) # 12 hr max

# Bcrypt work factor (12 rounds) used directly via bcrypt (no passlib dependency)
BCRYPT_ROUNDS: int = 12


# -----------------------------------------------------------------------------
# PASSWORD COMPLEXITY VALIDATION (AUTH-FIND-03)
# -----------------------------------------------------------------------------
def validate_password_strength(password: str) -> Tuple[bool, Optional[str]]:
    """
    Enforces centralized password security standards:
    - Requires at least 8 characters.
    - Checks maximum limit (72 bytes) to prevent Bcrypt truncation vulnerability.
    - Rejects common/compromised trivial passwords.

    Returns:
        (is_valid: bool, error_message: Optional[str])
    """
    if not password:
        return False, "Password cannot be empty."

    # Minimum length requirement: at least 8 characters
    if len(password) < 8:
        return False, "Wrong password length. Password must be at least 8 characters."

    # Bcrypt truncates silently at 72 bytes; enforce explicit upper limit
    if len(password.encode("utf-8")) > 72:
        return False, "Wrong password length. Password exceeds maximum length limit."

    # Check against known common/compromised dictionary
    cleaned = password.strip().lower()
    if cleaned in COMMON_PASSWORDS:
        return False, "This password is too common or easily guessable. Please choose a more secure password."

    return True, None


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Verifies a plain-text password against a stored Bcrypt hash in constant time."""
    if not plain_password or not hashed_password:
        return False
    try:
        return bcrypt.checkpw(plain_password.encode("utf-8"), hashed_password.encode("utf-8"))
    except (ValueError, TypeError):
        return False


def get_password_hash(password: str) -> str:
    """Generates a secure 12-round Bcrypt hash with per-hash cryptographic salt."""
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt(rounds=BCRYPT_ROUNDS)).decode("utf-8")


def create_access_token(
    data: Dict[str, Any],
    expires_delta: Optional[timedelta] = None,
    jti: Optional[str] = None
) -> Tuple[str, str, datetime]:
    """
    Generates an HS256 signed JSON Web Token (JWT) with user claims, expiration,
    and a unique cryptographic identifier (JTI) for server-side revocation tracking.

    Returns:
        (token_str: str, jti: str, expires_at: datetime)
    """
    to_encode = data.copy()
    now_utc = datetime.now(timezone.utc)
    if expires_delta:
        expire = now_utc + expires_delta
    else:
        expire = now_utc + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)

    session_jti = jti or str(uuid.uuid4())
    to_encode.update({
        "exp": expire,
        "iat": now_utc,
        "jti": session_jti
    })
    encoded_jwt = jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)
    return encoded_jwt, session_jti, expire
