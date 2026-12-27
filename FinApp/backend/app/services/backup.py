"""Backup & restore of the SQLite database.

Backups use SQLite's online backup API, so they are consistent even while the
app is running (WAL mode). Restoring validates the file first and always takes
a safety backup of the current database before replacing it.
"""
from __future__ import annotations

import re
import sqlite3
from datetime import datetime
from pathlib import Path

from ..database import SCHEMA_VERSION, Database
from ..errors import NotFound, ValidationFailed

NAME_RE = re.compile(r"^[A-Za-z0-9_.-]+\.db$")
REQUIRED_TABLES = {"household", "asset", "asset_valuation_history", "expense", "schema_version"}
SQLITE_HEADER = b"SQLite format 3\x00"


def _db_file(db: Database) -> Path:
    return Path(db.url.removeprefix("sqlite:///"))


def create_backup(db: Database, backup_dir: Path, label: str = "manual") -> dict:
    backup_dir.mkdir(parents=True, exist_ok=True)
    label = re.sub(r"[^A-Za-z0-9_-]", "", label)[:30] or "manual"
    name = f"finapp-{datetime.now():%Y%m%d-%H%M%S}-{label}.db"
    target = backup_dir / name
    src = sqlite3.connect(_db_file(db))
    dst = sqlite3.connect(target)
    try:
        src.backup(dst)
    finally:
        dst.close()
        src.close()
    return _info(target)


def _info(p: Path) -> dict:
    st = p.stat()
    return {"name": p.name, "size_bytes": st.st_size, "created_at": datetime.fromtimestamp(st.st_mtime).isoformat(timespec="seconds")}


def list_backups(backup_dir: Path) -> list[dict]:
    if not backup_dir.exists():
        return []
    return sorted((_info(p) for p in backup_dir.glob("*.db")), key=lambda x: x["created_at"], reverse=True)


def backup_path(backup_dir: Path, name: str) -> Path:
    if not NAME_RE.match(name):
        raise ValidationFailed("Invalid backup name")
    p = (backup_dir / name).resolve()
    if p.parent != backup_dir.resolve() or not p.exists():
        raise NotFound(f"Backup '{name}' not found")
    return p


def delete_backup(backup_dir: Path, name: str) -> dict:
    backup_path(backup_dir, name).unlink()
    return {"deleted": True}


def validate_backup_file(path: Path) -> None:
    with open(path, "rb") as f:
        if f.read(16) != SQLITE_HEADER:
            raise ValidationFailed("Not a SQLite database file")
    con = sqlite3.connect(f"file:{path.as_posix()}?mode=ro", uri=True)
    try:
        if con.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
            raise ValidationFailed("Backup file failed the integrity check")
        tables = {r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        missing = REQUIRED_TABLES - tables
        if missing:
            raise ValidationFailed(f"Not a FinApp database (missing tables: {', '.join(sorted(missing))})")
        version = con.execute("SELECT MAX(version) FROM schema_version").fetchone()[0] or 0
        if version > SCHEMA_VERSION:
            raise ValidationFailed("Backup was made by a newer version of FinApp")
    finally:
        con.close()


def restore(db: Database, backup_dir: Path, source: Path) -> dict:
    validate_backup_file(source)
    safety = create_backup(db, backup_dir, "pre-restore")
    db.engine.dispose()
    src = sqlite3.connect(source)
    dst = sqlite3.connect(_db_file(db))
    try:
        src.backup(dst)
    finally:
        dst.close()
        src.close()
    db.reconnect()
    db.create_schema()  # applies any pending migrations to older backups
    return {"restored": True, "safety_backup": safety["name"]}
