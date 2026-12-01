"""
Multi-Dimensional & User-Keyed Financial Rate Limiting (PostgreSQL-Backed)
==========================================================================
Shared across all Uvicorn worker processes via PostgreSQL `shared_rate_limits`.
Falls back to in-process lock only if the database is temporarily unreachable.
"""

import os
import time
from threading import Lock
from collections import defaultdict
from typing import Dict, List, Tuple, Optional
from sqlalchemy import text
from ..database import SessionLocal

RATE_LIMIT_LOCK = Lock()

# Configurable limits
URDU_RATE_LIMIT = int(os.getenv("RATE_LIMIT_URDU", "45"))
URDU_RATE_WINDOW = int(float(os.getenv("RATE_WINDOW_URDU", "60.0")))

FINANCIAL_USER_RATE_LIMIT = int(os.getenv("RATE_LIMIT_FINANCIAL_USER", "60"))
FINANCIAL_USER_WINDOW = int(float(os.getenv("RATE_WINDOW_FINANCIAL_USER", "60.0")))

FINANCIAL_IP_BURST_LIMIT = int(os.getenv("RATE_LIMIT_FINANCIAL_IP_BURST", "240"))
FINANCIAL_IP_WINDOW = int(float(os.getenv("RATE_WINDOW_FINANCIAL_IP", "60.0")))

TIMESTAMPS_STORE: Dict[str, List[float]] = defaultdict(list)


def _increment_pg_bucket(bucket_key: str, window_seconds: int) -> Optional[Tuple[int, int]]:
    """Atomically increments a fixed-window counter in PostgreSQL shared_rate_limits."""
    now_int = int(time.time())
    window_start = (now_int // window_seconds) * window_seconds
    retry_after = max(1, (window_start + window_seconds) - now_int)
    try:
        with SessionLocal() as db:
            row = db.execute(
                text("""
                    INSERT INTO shared_rate_limits (bucket_key, window_start, count)
                    VALUES (:bkey, :wstart, 1)
                    ON CONFLICT (bucket_key, window_start)
                    DO UPDATE SET count = shared_rate_limits.count + 1
                    RETURNING count
                """),
                {"bkey": bucket_key, "wstart": window_start},
            ).fetchone()
            # Occasional lightweight cleanup of expired buckets
            if now_int % 50 == 0:
                db.execute(
                    text("DELETE FROM shared_rate_limits WHERE window_start < :cutoff"),
                    {"cutoff": window_start - max(window_seconds * 5, 300)},
                )
            db.commit()
            return (int(row[0]), retry_after) if row else None
    except Exception:
        return None


def _memory_check(key: str, limit: int, window: int) -> Tuple[bool, int]:
    now = time.time()
    with RATE_LIMIT_LOCK:
        cutoff = now - window
        times = [t for t in TIMESTAMPS_STORE[key] if t > cutoff]
        if len(times) >= limit:
            TIMESTAMPS_STORE[key] = times
            retry_after = max(1, int(window - (now - min(times))))
            return True, retry_after
        times.append(now)
        TIMESTAMPS_STORE[key] = times
        return False, 0


def check_financial_rate_limit(user_id: Optional[int], client_ip: str) -> Tuple[bool, int, str]:
    """
    Evaluates financial operation rate limits across all workers.
    Returns (is_blocked, retry_after, reason).
    """
    if user_id is not None:
        u_res = _increment_pg_bucket(f"fin_user:{user_id}", FINANCIAL_USER_WINDOW)
        if u_res is not None:
            cnt, retry = u_res
            if cnt > FINANCIAL_USER_RATE_LIMIT:
                return True, retry, f"Personal financial transaction limit exceeded. Please wait {retry} seconds."
        else:
            blocked, retry = _memory_check(f"fin_user:{user_id}", FINANCIAL_USER_RATE_LIMIT, FINANCIAL_USER_WINDOW)
            if blocked:
                return True, retry, f"Personal financial transaction limit exceeded. Please wait {retry} seconds."

        ip_res = _increment_pg_bucket(f"fin_ip_burst:{client_ip}", FINANCIAL_IP_WINDOW)
        if ip_res is not None:
            cnt, retry = ip_res
            if cnt > FINANCIAL_IP_BURST_LIMIT:
                return True, retry, f"Store network financial limit exceeded. Please wait {retry} seconds."
        else:
            blocked, retry = _memory_check(f"fin_ip_burst:{client_ip}", FINANCIAL_IP_BURST_LIMIT, FINANCIAL_IP_WINDOW)
            if blocked:
                return True, retry, f"Store network financial limit exceeded. Please wait {retry} seconds."
        return False, 0, ""

    unauth_res = _increment_pg_bucket(f"fin_unauth:{client_ip}", FINANCIAL_USER_WINDOW)
    if unauth_res is not None:
        cnt, retry = unauth_res
        if cnt > FINANCIAL_USER_RATE_LIMIT:
            return True, retry, f"Rate limit exceeded. Please wait {retry} seconds."
        return False, 0, ""

    blocked, retry = _memory_check(f"fin_unauth:{client_ip}", FINANCIAL_USER_RATE_LIMIT, FINANCIAL_USER_WINDOW)
    if blocked:
        return True, retry, f"Rate limit exceeded. Please wait {retry} seconds."
    return False, 0, ""


def check_urdu_rate_limit(client_ip: str) -> Tuple[bool, int]:
    """Rate limiter for Urdu transliteration shared across workers."""
    res = _increment_pg_bucket(f"urdu:{client_ip}", URDU_RATE_WINDOW)
    if res is not None:
        cnt, retry = res
        return (cnt > URDU_RATE_LIMIT), (retry if cnt > URDU_RATE_LIMIT else 0)
    return _memory_check(f"urdu:{client_ip}", URDU_RATE_LIMIT, URDU_RATE_WINDOW)
