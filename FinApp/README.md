# FinApp: personal finance and retirement planning

A private, self-hosted web app for an Indian household (₹): bank accounts, the
retirement portfolio, fixed deposits, expenses, net-worth history, goals, and
retirement accumulation and withdrawal planning. It is built from
*Personal Finance Design.docx*.

* **Frontend**: React 18 + TypeScript + Vite, Recharts, decimal.js
* **Backend**: Python 3.11, FastAPI, SQLAlchemy 2, SQLite
* **Runs on**: Windows for development, Raspberry Pi 4 for hosting. Everything stays on
  your network; the app makes no external calls.

| Screen group | Pages |
|---|---|
| Dashboard | Financial overview (KPIs, 6 charts, as-of date, history and projection), Net worth, Asset allocation |
| Financial management | Current assets and bank accounts, Retirement portfolio, Fixed deposits, Expenses, Liabilities |
| Planning | Accumulation planner, Withdrawal and inflation simulator, Financial goals, Scenario comparison |
| Analytics | Portfolio, Expense, Historical net worth, Reports (CSV / Excel / print) |
| Settings | Account holders, Asset categories, Expense categories, Assumptions, Preferences, Backup and restore |

How each figure is calculated, and the assumptions behind it, are in
[docs/CALCULATIONS.md](docs/CALCULATIONS.md). The code layout is in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## 1. Set up a development machine (Windows)

**Prerequisites:** Python 3.11+, Node.js 18.18+ or 20+ (22 LTS recommended), and
access to PyPI and npm. On a corporate network, point pip and npm at your approved
package mirror first.

> Setting up a different PC, or one with other Python or Node versions? Follow
> [docs/DEV_SETUP_WINDOWS.md](docs/DEV_SETUP_WINDOWS.md). It covers version
> checks, side-by-side installs and the one-command setup
> `deploy\run_dev.ps1 -SetupOnly`.

```powershell
cd FinApp

# Backend
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements-dev.txt
cd ..

# Frontend
cd frontend
npm install
cd ..
```

### Run it

Use two terminals:

```powershell
# Terminal 1 - API on http://127.0.0.1:8000  (interactive API docs at /docs)
cd backend
.\.venv\Scripts\Activate.ps1
$env:FINAPP_DATA_DIR = "$env:LOCALAPPDATA\FinApp"   # keep the database out of OneDrive
$env:FINAPP_SEED_DEMO = "1"                         # optional: demo household on first start
uvicorn app.main:app --reload --port 8000
```

```powershell
# Terminal 2 - UI on http://localhost:5173  (proxies /api to port 8000)
cd frontend
npm run dev
```

Or start both at once: `powershell -ExecutionPolicy Bypass -File deploy\run_dev.ps1 -Demo`.

> **Keep the database out of OneDrive.** Syncing an open SQLite file can corrupt
> it. `FINAPP_DATA_DIR` (or `run_dev.ps1`, which defaults to
> `%LOCALAPPDATA%\FinApp`) puts it elsewhere. The default without the variable is
> `FinApp\data\`.

Demo data is loaded only into an **empty** database. To start fresh, stop the
server and delete the `finapp.db*` files in your data folder.

### Configuration (environment variables)

| Variable | Default | Meaning |
|---|---|---|
| `FINAPP_DATA_DIR` | `<repo>/data` | Folder for `finapp.db` and `backups/` |
| `FINAPP_DB_PATH` | `$FINAPP_DATA_DIR/finapp.db` | Explicit database file |
| `FINAPP_FRONTEND_DIST` | `<repo>/frontend/dist` | Built UI served by FastAPI |
| `FINAPP_USERNAME`, `FINAPP_PASSWORD` | unset | Turn on an HTTP Basic login when both are set |
| `FINAPP_SEED_DEMO` | `0` | `1` = load demo records into an empty database |

---

## 2. Test

```powershell
# Backend: calculations, shared withdrawal vectors, services, HTTP API
cd backend
.\.venv\Scripts\Activate.ps1
pytest

# Frontend: withdrawal engine (same vectors as the backend) and accumulation planner
cd ..\frontend
npm test
npm run typecheck
```

What is covered:

* `backend/tests/test_calculations.py`: money helpers, KPIs (no double counting,
  closed or renewed FDs excluded, missing ≠ zero), joint ownership, FD interest
  and maturity estimate, expense frequencies, one-time exclusion and versioned
  trends, goals, historical net worth.
* `backend/tests/test_withdrawal.py` and `frontend/src/calc/withdrawal.test.ts`:
  both engines against `shared/test-vectors/withdrawal.json`, plus closed form
  vs iteration, the r = g case, depletion, timing and tax modes.
* `backend/tests/test_services.py`: database rules (valuation history,
  soft close, FD renewal, expense versioning, scenarios not changing records,
  all 14 reports, backup and restore).
* `backend/tests/test_api.py`: endpoints, validation errors, Decimal
  serialisation, CSV/XLSX export, backups, Basic auth.

### Manual smoke test

1. Start with `FINAPP_SEED_DEMO=1` and open the Dashboard. Total Assets should be
   ₹1.56 Cr and the retirement corpus ₹1.39 Cr.
2. **Fixed Deposits**: one FD shows a maturity reminder. Renew it; the old one
   becomes *Renewed* and drops out of the active total.
3. **Expenses**: edit an amount with a later effective date, then open
   *History*. Both versions are listed.
4. **Withdrawal simulator**: the default ₹2.70 Cr / ₹80,000 / 8% / 6% / 35 years
   gives crossover in year 30 with no depletion (annual model). Switch to the
   monthly model, save a scenario, and compare it with a preset.
5. **Settings → Backup**: create a backup, download it, and restore it.

---

## 3. Host on a Raspberry Pi 4

Recommended: **Raspberry Pi OS (64-bit) Bookworm**, which ships Python 3.11.
The 64-bit OS gets prebuilt wheels for every dependency. The 4 GB model is more
than enough, because the app is a single small Python process.

### 3.1 Build a release on Windows

```powershell
powershell -ExecutionPolicy Bypass -File deploy\package_release.ps1
#   -Wheelhouse   also bundles Linux ARM64 wheels, for a Pi without internet access
#   -SkipTests    skips `npm test`
```

This runs `npm ci`, `npm test` and `npm run build`, then writes
`release\finapp-<version>.tar.gz` containing `backend/`, `frontend/dist/`,
`shared/`, `deploy/` and the docs. The UI is built on Windows, so the Pi needs no
Node.js.

### 3.2 Install on the Pi

Copy the archive to the Pi (WinSCP, a USB stick or a network share), then:

```bash
sudo apt update && sudo apt install -y python3-venv curl
tar -xzf finapp-1.0.0.tar.gz
cd finapp-1.0.0
bash deploy/install_pi.sh
```

The installer:

* creates `.venv` and installs `backend/requirements.txt` (offline from
  `wheelhouse/` if it is present);
* creates the data folder `~/finapp-data` (mode 700), which is kept across
  upgrades;
* optionally asks for a login and stores it in `/etc/finapp.env` (mode 600);
* installs and starts the systemd service **finapp** (uvicorn, port 8000, one
  worker, restarts on failure);
* installs the timer **finapp-backup.timer**, which takes a nightly 02:30 backup
  to `~/finapp-data/backups` and keeps the 30 newest;
* checks `/api/health` and prints the URL, for example `http://192.168.1.50:8000`.

Options: `FINAPP_PORT=8080 FINAPP_HOST=127.0.0.1 FINAPP_DATA_DIR=/mnt/ssd/finapp bash deploy/install_pi.sh`.

### 3.3 Operate

```bash
systemctl status finapp                 # running?
journalctl -u finapp -f                 # logs
sudo systemctl restart finapp           # restart
systemctl list-timers finapp-backup     # next backup
```

* **Upgrade**: build a new release, unpack it to the **same** folder (the `.venv`
  and the data folder are reused), and run `bash deploy/install_pi.sh` again.
  Take a backup from Settings first.
* **Move data from Windows to the Pi**: on Windows, Settings → Backup → Download.
  On the Pi, Settings → Backup → Upload and restore. Restore checks the file,
  keeps a safety copy of the current database, then swaps it in.
* **Off-device copies**: copy `~/finapp-data/backups` to another disk or NAS now
  and then. A backup on the same SD card will not survive a card failure. An SSD
  over USB 3 is more reliable than an SD card for the data folder.

### 3.4 Security

* Keep FinApp on your home LAN. **Do not port-forward it to the internet.** For
  remote access use a VPN into your home network (for example WireGuard or
  Tailscale).
* If other people use your network, turn on the login (`FINAPP_USERNAME` /
  `FINAPP_PASSWORD` in `/etc/finapp.env`, then `sudo systemctl restart finapp`).
  Basic auth sends the password with every request, so for anything beyond a
  trusted LAN put FinApp behind HTTPS. Caddy is the simplest option:
  `reverse_proxy 127.0.0.1:8000`, with FinApp listening on `127.0.0.1`.
* The service runs as your normal user with `NoNewPrivileges`, `PrivateTmp` and
  a read-only system, and can write only to the data folder.

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| `pip install` says `from versions: none` for every package | The proxy in your `pip.ini` is refusing connections. Bypass it: `pip install -r requirements-dev.txt --proxy=""` |
| `npm install` fails with `403 Forbidden` from registry.npmjs.org | The public npm registry is blocked on this network. Point npm at your approved private npm registry. |
| `http://pi:8000` shows JSON saying the frontend is not built | `frontend/dist` is missing from the release. Rebuild with `package_release.ps1`. |
| `database is locked` | Two processes are using one database file. Run a single server per data folder, and not inside OneDrive. |
| pip fails on the Pi building `pydantic-core` | You are on 32-bit Raspberry Pi OS. Use the 64-bit OS, or build with `-Wheelhouse` on a machine with internet access. |
| Restore rejected | The file is not a FinApp SQLite backup, or comes from a newer schema version. |
| Numbers show as `—` | A value is missing (not zero), for example monthly income in Settings → Assumptions. |
