"""Runtime configuration, read from environment variables.

FINAPP_DATA_DIR       folder holding finapp.db and backups/ (default: <repo>/data)
FINAPP_DB_PATH        explicit database file path (overrides FINAPP_DATA_DIR/finapp.db)
FINAPP_FRONTEND_DIST  folder with the built React app (default: <repo>/frontend/dist)
FINAPP_USERNAME       optional HTTP Basic auth user (auth is off when unset)
FINAPP_PASSWORD       optional HTTP Basic auth password
FINAPP_SEED_DEMO      "1" to load demo records into an empty database
"""
from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]


@dataclass(frozen=True)
class Settings:
    data_dir: Path
    db_path: Path
    backup_dir: Path
    frontend_dist: Path
    username: str | None
    password: str | None
    seed_demo: bool

    @property
    def auth_enabled(self) -> bool:
        return bool(self.username and self.password)

    @property
    def database_url(self) -> str:
        return f"sqlite:///{self.db_path.as_posix()}"


def load_settings() -> Settings:
    data_dir = Path(os.environ.get("FINAPP_DATA_DIR", REPO_ROOT / "data")).resolve()
    db_path = Path(os.environ.get("FINAPP_DB_PATH", data_dir / "finapp.db")).resolve()
    return Settings(
        data_dir=data_dir,
        db_path=db_path,
        backup_dir=data_dir / "backups",
        frontend_dist=Path(os.environ.get("FINAPP_FRONTEND_DIST", REPO_ROOT / "frontend" / "dist")).resolve(),
        username=os.environ.get("FINAPP_USERNAME") or None,
        password=os.environ.get("FINAPP_PASSWORD") or None,
        seed_demo=os.environ.get("FINAPP_SEED_DEMO", "0") == "1",
    )
