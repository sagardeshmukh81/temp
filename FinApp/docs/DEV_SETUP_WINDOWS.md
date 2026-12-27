# Development setup on another Windows machine

These steps work whatever Python or Node versions the machine already has. The app
uses its own **virtual environment** (`backend\.venv`) for Python packages and
its own `frontend\node_modules` for JavaScript packages, so it does not change or
depend on other projects on the machine.

## Versions

| Tool | Minimum | Recommended | Why |
|---|---|---|---|
| Python | **3.11** | 3.11 (the Raspberry Pi runs 3.11) | FastAPI, Starlette and Uvicorn need 3.11+. 3.12 and 3.13 also work. |
| Node.js | **18.18**, or 20+ | 22 LTS (24 also tested) | Vite 5 and Vitest 2 |
| npm | ships with Node | | |

Several Python versions can be installed side by side; the `py` launcher picks
one (`py -3.11`). Node is a single global install unless you use a version manager
(step 3).

## 1. Copy the code, without the machine-specific folders

Do **not** copy `backend\.venv`, `frontend\node_modules`, `frontend\dist` or
`data\`. A virtual environment contains absolute paths to this machine's Python
and will not work elsewhere, and `data\` holds your personal database.

Put the project **outside OneDrive** (for example `C:\dev\FinApp`). Otherwise
OneDrive syncs thousands of package files, and a `.venv` synced from another PC
arrives broken.

```powershell
robocopy "<path-to>\FinApp" "C:\dev\FinApp" /E /XD .venv node_modules dist data __pycache__ .pytest_cache release
```

Better long-term: put the project under Git (`git init`, commit, push to a
private repository) and `git clone` it on each machine. The `.gitignore` already
excludes those folders.

## 2. Check what is installed

```powershell
py -0p             # every installed Python and its path (needs the Python launcher)
python --version
node --version
npm --version
```

## 3. Install what is missing

**Python**: if `py -0p` lists no 3.11 or newer:

```powershell
winget install Python.Python.3.11
```

Or use the installer from python.org and tick *py launcher*. This does not
remove older Pythons that other projects use.

**Node.js**:

* **No Node, or nothing else depends on the current one:**
  `winget install OpenJS.NodeJS.LTS`
* **The machine needs an older Node for other work:** use nvm-windows to switch
  versions per terminal. Uninstall the existing Node first (nvm-windows requires
  this), then run `winget install CoreyButler.NVMforWindows`. In a new
  **administrator** terminal, run `nvm install 22` and `nvm use 22`. Run
  `nvm use <old>` to go back. The repo's `.nvmrc` records 22.

**Open a new terminal** after installing, so the updated PATH is picked up.

## 4. Package registries (company network only)

On a home or personal network, skip this step.

* **pip**: if `pip install` says `from versions: none` for every package, the
  proxy in `%APPDATA%\pip\pip.ini` is refusing connections. Add `--proxy=""`
  (or `-NoProxy` with the script below).
* **npm**: if your network uses a private npm registry, `%USERPROFILE%\.npmrc`
  must point to it with valid values:

  ```ini
  registry=https://<your-registry-host>/<npm-repository>/
  //<your-registry-host>/<npm-repository>/:_authToken=<your token>
  ```

  Check it with `npm ping` (expect `PONG`).

## 5a. Automatic setup (recommended)

```powershell
cd C:\dev\FinApp
powershell -ExecutionPolicy Bypass -File deploy\run_dev.ps1 -SetupOnly -NoProxy
```

The script:

* finds a suitable Python (3.11 first, then 3.12, 3.13, 3.14, then `python` on
  PATH) and rejects anything older than 3.11;
* creates `backend\.venv` and installs `requirements-dev.txt` into it;
* checks the Node version;
* runs `npm ci`, which installs the exact versions in `package-lock.json`.

Options: `-Python 3.12` uses a specific version, and `-Recreate` rebuilds
`.venv` and `node_modules` from scratch. Leave out `-NoProxy` off the company
network.

## 5b. Manual setup (same result)

```powershell
# Backend - a virtual environment keeps FinApp's packages separate
cd C:\dev\FinApp\backend
py -3.11 -m venv .venv            # or: python -m venv .venv   if python --version shows 3.11+
.\.venv\Scripts\Activate.ps1      # the prompt now starts with (.venv)
python --version                  # must be 3.11 or newer
python -m pip install --upgrade pip
pip install -r requirements-dev.txt          # add  --proxy=""  on the company network

# Frontend
cd ..\frontend
node --version                    # 18.18+ or 20+
npm ci                            # exact, tested versions from package-lock.json
```

If `Activate.ps1` is blocked ("running scripts is disabled"), choose one:

* run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once;
* call `.\.venv\Scripts\python.exe` directly instead of `python`;
* in `cmd.exe`, use `.venv\Scripts\activate.bat`.

## 6. Verify

```powershell
cd C:\dev\FinApp\backend
.\.venv\Scripts\python.exe -m pytest           # expect: 80 passed

cd ..\frontend
npm run typecheck
npm test                                       # expect: 35 passed
npm run build
```

## 7. Run

```powershell
cd C:\dev\FinApp
powershell -ExecutionPolicy Bypass -File deploy\run_dev.ps1 -Demo     # -Demo only on the first run, for sample data
```

* Frontend (live reload): http://localhost:5173
* API docs: http://127.0.0.1:8000/docs
* The database is in `%LOCALAPPDATA%\FinApp` (outside OneDrive).

To bring your real data across: on the old machine, Settings → Backup →
**Download**. On the new machine, Settings → Backup → **Upload and restore**.

**VS Code**: *Python: Select Interpreter* → `backend\.venv\Scripts\python.exe`.
New terminals then activate the environment automatically.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `py`, `node` or `npm` "is not recognized" right after installing | Open a new terminal. PATH changes only reach new terminals. |
| `py -3.11`: *No suitable Python runtime found* | That version is not installed. See step 3, or pass `-Python 3.12` for one that is. |
| `.venv` errors such as *No Python at 'C:\Users\…'* | The `.venv` was copied or synced from another PC. Run `run_dev.ps1 -Recreate`, or delete `backend\.venv` and repeat step 5. |
| pip builds `pydantic-core` from source (asks for Rust or a C++ compiler) | That Python version is too new to have prebuilt packages yet. Use 3.11 or 3.12. |
| pip: `from versions: none` for every package | Proxy problem. Add `--proxy=""` (step 4). |
| npm: `ERR_INVALID_URL` | `.npmrc` still has template placeholders (step 4). |
| npm: `403 Forbidden` from registry.npmjs.org | The public registry is blocked. Configure your private npm registry (step 4). |
| npm: `EBADENGINE` warning | Node is too old. Install 22 LTS (step 3). |
| `npm ci`: *package.json and package-lock.json are not in sync* | Run `npm install` once to update the lock file, then commit it. |
| Port 8000 or 5173 already in use | Stop the other process, or run `uvicorn … --port 8001`. For the frontend, also change the proxy target in `vite.config.ts`. |
