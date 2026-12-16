"""
Verification tests for Item Search Result Sorting and Relevance
on GET /api/items/paginated against PostgreSQL.
"""
from datetime import datetime, timedelta, timezone
from decimal import Decimal
import uuid

import pytest
from fastapi.testclient import TestClient

from backend.main import app
from backend.database import SessionLocal
from backend import models
from backend.api.auth import create_access_token
from backend.security.csrf import generate_csrf_token


@pytest.fixture(scope="module")
def client():
    db = SessionLocal()
    admin_user = (
        db.query(models.AuthUser)
        .filter(models.AuthUser.is_active == True)
        .order_by(models.AuthUser.id.asc())
        .first()
    )
    assert admin_user is not None, "An active user is required in the database for integration tests"
    admin_id = admin_user.id
    admin_username = admin_user.username

    token, jti, expire_dt = create_access_token(data={"sub": admin_username})

    now = datetime.now(timezone.utc)
    session_rec = models.AuthSession(
        jti=jti,
        user_id=admin_id,
        created_at=now,
        expires_at=expire_dt,
        absolute_expires_at=now + timedelta(hours=2),
        last_activity_at=now,
        last_activity=now,
        is_revoked=False,
    )
    db.add(session_rec)
    db.commit()
    db.close()

    csrf_token = generate_csrf_token(jti)

    try:
        with TestClient(app) as c:
            c.cookies.set("session", token)
            c.headers.update({"X-CSRF-Token": csrf_token})
            yield c
    finally:
        db_clean = SessionLocal()
        db_clean.query(models.AuthSession).filter(models.AuthSession.jti == jti).delete()
        db_clean.commit()
        db_clean.close()


@pytest.fixture(scope="module")
def seeded_items():
    tag = f"TST{uuid.uuid4().hex[:6].upper()}"
    category_name = f"Cat-{tag}"
    manufacturer_name = f"Mfg-{tag}"

    items_spec = [
        # Contains matches (alphabetically earlier than prefix matches)
        (f"APPLE {tag} JAR", f"سیب {tag} جار"),
        (f"FRUIT {tag} JAR", f"پھل {tag} جار"),
        (f"OTHER ITEMS CONTAINING {tag}", f"دیگر {tag} آئٹمز"),
        # Prefix matches
        (f"{tag} TOFFEE", f"{tag} ٹافی"),
        (f"{tag} JAR", f"{tag} جار"),
        (f"{tag} BISCUIT 10", f"{tag} بسکٹ 10"),
        # Exact match
        (f"{tag}", f"{tag}"),
    ]

    db = SessionLocal()
    created_ids = []
    try:
        for idx, (name, name_urdu) in enumerate(items_spec):
            item = models.Item(
                name=name,
                name_urdu=name_urdu,
                barcode=f"BC-{tag}-{idx}",
                category_name=category_name,
                manufacturer_name=manufacturer_name,
                cost_price=Decimal("10.00"),
                sale_price_1=Decimal("15.00"),
                stock=Decimal("5"),
                is_active=True,
            )
            db.add(item)
            db.flush()
            created_ids.append(item.id)
        db.commit()
        yield {
            "tag": tag,
            "category": category_name,
            "manufacturer": manufacturer_name,
            "ids": created_ids,
        }
    finally:
        db_clean = SessionLocal()
        db_clean.query(models.Item).filter(models.Item.id.in_(created_ids)).delete(
            synchronize_session=False
        )
        db_clean.commit()
        db_clean.close()


def test_exact_then_prefix_then_contains_order(client, seeded_items):
    tag = seeded_items["tag"]
    resp = client.get(
        "/api/items/paginated",
        params={"search": tag, "category": seeded_items["category"], "page": 1, "page_size": 50},
    )
    assert resp.status_code == 200
    names = [item["name"] for item in resp.json()["items"]]

    assert names == [
        f"{tag}",                          # Tier 0: Exact match
        f"{tag} BISCUIT 10",               # Tier 1: Prefix matches (sorted alphabetically)
        f"{tag} JAR",
        f"{tag} TOFFEE",
        f"APPLE {tag} JAR",                # Tier 2: Contains matches (sorted alphabetically)
        f"FRUIT {tag} JAR",
        f"OTHER ITEMS CONTAINING {tag}",
    ]


def test_case_insensitive_search_relevance(client, seeded_items):
    tag = seeded_items["tag"]
    resp = client.get(
        "/api/items/paginated",
        params={"search": tag.lower(), "category": seeded_items["category"]},
    )
    assert resp.status_code == 200
    names = [item["name"] for item in resp.json()["items"]]
    assert names[0] == f"{tag}"
    assert names[1:4] == [f"{tag} BISCUIT 10", f"{tag} JAR", f"{tag} TOFFEE"]
    assert names[4:] == [
        f"APPLE {tag} JAR",
        f"FRUIT {tag} JAR",
        f"OTHER ITEMS CONTAINING {tag}",
    ]


def test_urdu_search_relevance(client, seeded_items):
    tag = seeded_items["tag"]
    # Search by Urdu prefix that matches exact/prefix/contains via name_urdu
    resp = client.get(
        "/api/items/paginated",
        params={"search": f"{tag} جار", "category": seeded_items["category"]},
    )
    assert resp.status_code == 200
    names = [item["name"] for item in resp.json()["items"]]
    assert names[0] == f"{tag} JAR"


def test_pagination_preserves_relevance_order(client, seeded_items):
    tag = seeded_items["tag"]
    page1 = client.get(
        "/api/items/paginated",
        params={"search": tag, "category": seeded_items["category"], "page": 1, "page_size": 3},
    )
    page2 = client.get(
        "/api/items/paginated",
        params={"search": tag, "category": seeded_items["category"], "page": 2, "page_size": 3},
    )
    assert page1.status_code == 200
    assert page2.status_code == 200

    p1_data = page1.json()
    p2_data = page2.json()
    assert p1_data["pagination"]["total"] == 7
    assert p1_data["pagination"]["totalPages"] == 3
    assert [i["name"] for i in p1_data["items"]] == [
        f"{tag}",
        f"{tag} BISCUIT 10",
        f"{tag} JAR",
    ]
    assert [i["name"] for i in p2_data["items"]] == [
        f"{tag} TOFFEE",
        f"APPLE {tag} JAR",
        f"FRUIT {tag} JAR",
    ]
