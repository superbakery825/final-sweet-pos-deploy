"""
Database Connection & Session Factory Module
=============================================
Manages the SQLAlchemy PostgreSQL connection engine, connection pool lifecycle,
declarative Base class for ORM models, and the request-scoped session dependency.
"""

import os
from typing import Generator, Optional
from dotenv import load_dotenv
from sqlalchemy import create_engine
from sqlalchemy.orm import declarative_base, sessionmaker, Session

# Load environment configuration (.env)
load_dotenv()

# Retrieve primary database connection string with a safe local fallback
RAW_DATABASE_URL: Optional[str] = os.getenv("DATABASE_URL")
ENV_MODE = (os.getenv("ENVIRONMENT") or "development").strip().lower()
IS_PRODUCTION = ENV_MODE in ("production", "prod")

# In production mode, strictly require DATABASE_URL and reject default dev placeholders
DEFAULT_DEV_DB = "postgresql://pos_app:pos_app@localhost:5432/pos_db"
if IS_PRODUCTION:
    if not RAW_DATABASE_URL or not RAW_DATABASE_URL.strip() or RAW_DATABASE_URL.strip() == DEFAULT_DEV_DB:
        raise RuntimeError(
            "FATAL: Insecure or default DATABASE_URL detected in production environment. "
            "A dedicated, strong production database connection string is required."
        )
    DATABASE_URL: str = RAW_DATABASE_URL.strip()
else:
    DATABASE_URL: str = RAW_DATABASE_URL.strip() if RAW_DATABASE_URL and RAW_DATABASE_URL.strip() else DEFAULT_DEV_DB

# Normalize legacy postgres:// URI scheme to postgresql:// (required by SQLAlchemy 2.0+)
if DATABASE_URL.startswith("postgres://"):
    DATABASE_URL = DATABASE_URL.replace("postgres://", "postgresql://", 1)

SQLALCHEMY_DATABASE_URL: str = DATABASE_URL

# -----------------------------------------------------------------------------
# SQLALCHEMY ENGINE & CONNECTION POOL CONFIGURATION
# -----------------------------------------------------------------------------
# pool_pre_ping: Tests connections before handing them to requests, dropping dead sockets.
# pool_recycle: Reconnects pooled connections after 30 minutes to prevent server timeouts.
# pool_size: Maximum number of persistent connections held open in the pool.
# max_overflow: Temporary burst connections allowed during heavy traffic spikes.
DB_POOL_SIZE = int(os.getenv("DB_POOL_SIZE", "5"))
DB_MAX_OVERFLOW = int(os.getenv("DB_MAX_OVERFLOW", "10"))

engine = create_engine(
    DATABASE_URL,
    pool_pre_ping=True,
    pool_recycle=1800,
    pool_size=DB_POOL_SIZE,
    max_overflow=DB_MAX_OVERFLOW,
    pool_timeout=30,
    connect_args={
        "options": "-c statement_timeout=30000 -c lock_timeout=5000 -c idle_in_transaction_session_timeout=60000"
    },
)

# Session factory bound to the PostgreSQL engine
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

# Declarative base class for all database models
Base = declarative_base()

# -----------------------------------------------------------------------------
# FASTAPI REQUEST-SCOPED SESSION DEPENDENCY
# -----------------------------------------------------------------------------
def get_db() -> Generator[Session, None, None]:
    """
    Yields a thread-safe database session for the lifetime of a single HTTP request.
    Guarantees session closure in a finally block upon request completion or exception.
    """
    db: Session = SessionLocal()
    try:
        yield db
    finally:
        db.close()
