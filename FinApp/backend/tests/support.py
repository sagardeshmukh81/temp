"""Helpers shared by the test modules."""
from __future__ import annotations

from pathlib import Path

from app.config import Settings


def make_settings(tmp_path: Path, **overrides) -> Settings:
    data = tmp_path / "data"
    values = dict(
        data_dir=data,
        db_path=data / "finapp.db",
        backup_dir=data / "backups",
        frontend_dist=tmp_path / "no-dist",
        username=None,
        password=None,
        seed_demo=False,
    )
    values.update(overrides)
    return Settings(**values)
