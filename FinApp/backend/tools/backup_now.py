"""Take a consistent backup of the FinApp database from the command line.

Used by the nightly systemd timer on the Raspberry Pi; safe to run while the
server is running (it uses SQLite's online backup API).

    python tools/backup_now.py            # keeps the 30 newest scheduled backups
    python tools/backup_now.py --keep 60

Reads the same FINAPP_DATA_DIR / FINAPP_DB_PATH variables as the server.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.config import load_settings  # noqa: E402
from app.database import init_database  # noqa: E402
from app.services.backup import create_backup  # noqa: E402

LABEL = "scheduled"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--keep", type=int, default=30, help="scheduled backups to keep (manual ones are never pruned)")
    args = parser.parse_args()

    settings = load_settings()
    if not settings.db_path.exists():
        print(f"No database at {settings.db_path}; nothing to back up.", file=sys.stderr)
        return 1
    db = init_database(settings.database_url)
    info = create_backup(db, settings.backup_dir, LABEL)
    db.engine.dispose()
    print(f"Backup written: {settings.backup_dir / info['name']} ({info['size_bytes']} bytes)")

    scheduled = sorted(settings.backup_dir.glob(f"finapp-*-{LABEL}.db"), reverse=True)  # names sort by timestamp
    for old in scheduled[max(args.keep, 1):]:
        old.unlink()
        print(f"Pruned old backup: {old.name}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
