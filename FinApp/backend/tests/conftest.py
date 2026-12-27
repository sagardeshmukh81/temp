"""Shared pytest fixtures.

Every test that touches the database gets its own temporary SQLite file, so tests
are independent and never see (or modify) the real data/finapp.db.
"""
from __future__ import annotations

import sys
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[1]
if str(BACKEND) not in sys.path:
    sys.path.insert(0, str(BACKEND))

from app.database import init_database  # noqa: E402
from app.seed import seed_defaults, seed_demo  # noqa: E402
from tests.support import make_settings  # noqa: E402

VECTORS = BACKEND.parent / "shared" / "test-vectors" / "withdrawal.json"


@pytest.fixture()
def db(tmp_path):
    database = init_database(f"sqlite:///{(tmp_path / 'test.db').as_posix()}")
    with database.session() as s:
        seed_defaults(s)
    yield database
    database.engine.dispose()


@pytest.fixture()
def session(db):
    """Session on a database holding only the default reference data."""
    with db.session() as s:
        yield s


@pytest.fixture()
def demo(db):
    """Session on a database seeded with the demo household."""
    with db.session() as s:
        seed_demo(s)
        yield s


@pytest.fixture()
def client(tmp_path):
    pytest.importorskip("fastapi")
    pytest.importorskip("httpx")
    from fastapi.testclient import TestClient

    from app.main import create_app

    with TestClient(create_app(make_settings(tmp_path, seed_demo=True))) as c:
        yield c
