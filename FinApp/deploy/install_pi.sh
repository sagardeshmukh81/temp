#!/usr/bin/env bash
# Install or upgrade FinApp on a Raspberry Pi (Raspberry Pi OS Bookworm, Python 3.11).
#
# Run from the unpacked release folder (the one containing backend/ and frontend/dist/):
#     bash deploy/install_pi.sh
#
# Options (environment variables):
#     FINAPP_PORT=8000                 port to listen on
#     FINAPP_HOST=0.0.0.0              0.0.0.0 = reachable on your LAN, 127.0.0.1 = this Pi only
#     FINAPP_DATA_DIR=~/finapp-data    where the database and backups live (kept across upgrades)
#     FINAPP_WHEELHOUSE=./wheelhouse   install Python packages offline from this folder if present
#
# The script asks for sudo only to install the systemd units.
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUN_USER="$(id -un)"
PORT="${FINAPP_PORT:-8000}"
HOST="${FINAPP_HOST:-0.0.0.0}"
DATA_DIR="${FINAPP_DATA_DIR:-$HOME/finapp-data}"
WHEELHOUSE="${FINAPP_WHEELHOUSE:-$APP_DIR/wheelhouse}"
VENV="$APP_DIR/.venv"
ENV_FILE="/etc/finapp.env"

echo "==> FinApp install"
echo "    app dir : $APP_DIR"
echo "    data dir: $DATA_DIR"
echo "    listen  : $HOST:$PORT (user $RUN_USER)"

[ -f "$APP_DIR/backend/requirements.txt" ] || { echo "backend/requirements.txt not found - run from the release folder"; exit 1; }
[ -f "$APP_DIR/frontend/dist/index.html" ] || echo "WARNING: frontend/dist is missing; only the API will be served. Build it on Windows with deploy/package_release.ps1."

PY="$(command -v python3.11 || command -v python3)"
"$PY" - <<'EOF'
import sys
if sys.version_info < (3, 11):
    raise SystemExit(f"Python 3.11+ required, found {sys.version.split()[0]}")
EOF
"$PY" -c "import venv, ensurepip" 2>/dev/null || { echo "Install venv support first:  sudo apt install python3-venv"; exit 1; }

echo "==> Python environment"
[ -d "$VENV" ] || "$PY" -m venv "$VENV"
if [ -d "$WHEELHOUSE" ]; then
  "$VENV/bin/pip" install --no-index --find-links "$WHEELHOUSE" -r "$APP_DIR/backend/requirements.txt"
else
  "$VENV/bin/pip" install --upgrade pip
  "$VENV/bin/pip" install -r "$APP_DIR/backend/requirements.txt"
fi

echo "==> Data folder"
mkdir -p "$DATA_DIR/backups"
chmod 700 "$DATA_DIR"

echo "==> Optional login (stored in $ENV_FILE, readable by root only)"
if [ ! -f "$ENV_FILE" ]; then
  read -r -p "    Protect the app with a username/password? [y/N] " ans || ans=n
  if [[ "${ans,,}" == y* ]]; then
    read -r -p "    Username: " FU
    read -r -s -p "    Password: " FP; echo
    printf 'FINAPP_USERNAME=%s\nFINAPP_PASSWORD=%s\n' "$FU" "$FP" | sudo tee "$ENV_FILE" >/dev/null
  else
    sudo touch "$ENV_FILE"
  fi
  sudo chmod 600 "$ENV_FILE"
fi

echo "==> systemd units"
sudo tee /etc/systemd/system/finapp.service >/dev/null <<EOF
[Unit]
Description=FinApp personal finance server
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=$RUN_USER
WorkingDirectory=$APP_DIR/backend
Environment=FINAPP_DATA_DIR=$DATA_DIR
Environment=PYTHONUNBUFFERED=1
EnvironmentFile=-$ENV_FILE
ExecStart=$VENV/bin/uvicorn app.main:app --host $HOST --port $PORT --workers 1 --proxy-headers
Restart=on-failure
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full
ReadWritePaths=$DATA_DIR

[Install]
WantedBy=multi-user.target
EOF

sudo tee /etc/systemd/system/finapp-backup.service >/dev/null <<EOF
[Unit]
Description=FinApp nightly database backup

[Service]
Type=oneshot
User=$RUN_USER
WorkingDirectory=$APP_DIR/backend
Environment=FINAPP_DATA_DIR=$DATA_DIR
ExecStart=$VENV/bin/python tools/backup_now.py --keep 30
EOF

sudo tee /etc/systemd/system/finapp-backup.timer >/dev/null <<EOF
[Unit]
Description=Run the FinApp backup every night

[Timer]
OnCalendar=*-*-* 02:30:00
Persistent=true

[Install]
WantedBy=timers.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable --now finapp.service finapp-backup.timer
sudo systemctl restart finapp.service

echo "==> Health check"
for _ in $(seq 1 20); do
  if curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1; then
    echo "    FinApp is running:  http://$(hostname -I | awk '{print $1}'):$PORT"
    exit 0
  fi
  sleep 1
done
echo "    The service did not answer yet. Check:  journalctl -u finapp -n 50 --no-pager"
exit 1
