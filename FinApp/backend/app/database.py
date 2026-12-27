"""Database engine, session handling and the exact-decimal column type.

SQLite has no true DECIMAL type (NUMERIC columns are stored as floats), so every
monetary or rate value is stored as TEXT through :class:`DecimalText` and is always
read back as ``decimal.Decimal``. Arithmetic therefore never touches binary floats.
"""
from __future__ import annotations

from contextlib import contextmanager
from decimal import Decimal
from pathlib import Path
from typing import Iterator

from sqlalchemy import String, create_engine, event, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from sqlalchemy.types import TypeDecorator


class DecimalText(TypeDecorator):
    """Stores Decimal values losslessly as text; returns Decimal (or None)."""

    impl = String(40)
    cache_ok = True

    def process_bind_param(self, value, dialect):
        if value is None:
            return None
        if isinstance(value, float):
            raise TypeError("Floats are not accepted for monetary columns; use Decimal or str")
        dec = value if isinstance(value, Decimal) else Decimal(str(value))
        if not dec.is_finite():
            raise ValueError("Non-finite decimal values cannot be stored")
        return format(dec, "f")

    def process_result_value(self, value, dialect):
        if value is None or value == "":
            return None
        return Decimal(value)


class Base(DeclarativeBase):
    pass


SCHEMA_VERSION = 1


class Database:
    """Owns the engine/session factory so it can be re-created after a restore."""

    def __init__(self, url: str):
        self.url = url
        self.engine: Engine = self._make_engine(url)
        self.SessionLocal = sessionmaker(bind=self.engine, autoflush=False, expire_on_commit=False)

    @staticmethod
    def _make_engine(url: str) -> Engine:
        if url.startswith("sqlite:///") and ":memory:" not in url:
            Path(url.removeprefix("sqlite:///")).parent.mkdir(parents=True, exist_ok=True)
        engine = create_engine(url, connect_args={"check_same_thread": False}, future=True)

        @event.listens_for(engine, "connect")
        def _sqlite_pragmas(dbapi_conn, _record):  # pragma: no cover - trivial
            cur = dbapi_conn.cursor()
            cur.execute("PRAGMA foreign_keys=ON")
            cur.execute("PRAGMA journal_mode=WAL")
            cur.execute("PRAGMA synchronous=NORMAL")
            cur.close()

        return engine

    def reconnect(self) -> None:
        self.engine.dispose()
        self.engine = self._make_engine(self.url)
        self.SessionLocal.configure(bind=self.engine)

    def create_schema(self) -> None:
        from . import models  # noqa: F401  (registers tables)

        Base.metadata.create_all(self.engine)
        with self.engine.begin() as conn:
            conn.execute(text("CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)"))
            current = conn.execute(text("SELECT MAX(version) FROM schema_version")).scalar()
            if current is None:
                conn.execute(text("INSERT INTO schema_version (version) VALUES (:v)"), {"v": SCHEMA_VERSION})
            # Future migrations: `if current < 2: ...` blocks go here, in order.

    @contextmanager
    def session(self) -> Iterator[Session]:
        s = self.SessionLocal()
        try:
            yield s
        finally:
            s.close()


_db: Database | None = None


def init_database(url: str) -> Database:
    global _db
    _db = Database(url)
    _db.create_schema()
    return _db


def get_database() -> Database:
    if _db is None:
        raise RuntimeError("Database not initialised")
    return _db


def get_session() -> Iterator[Session]:
    """FastAPI dependency: one session per request."""
    with get_database().session() as s:
        yield s
