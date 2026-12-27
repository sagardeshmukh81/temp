# Set up (first run) and start FinApp for development on Windows:
# backend on http://127.0.0.1:8000, Vite dev server on http://localhost:5173.
#
#   powershell -ExecutionPolicy Bypass -File deploy\run_dev.ps1                  # start (sets up on first run)
#   powershell -ExecutionPolicy Bypass -File deploy\run_dev.ps1 -Demo            # load demo data into an empty database
#   powershell -ExecutionPolicy Bypass -File deploy\run_dev.ps1 -Python 3.12     # use a specific installed Python
#   powershell -ExecutionPolicy Bypass -File deploy\run_dev.ps1 -NoProxy         # pip ignores the proxy in pip.ini
#   powershell -ExecutionPolicy Bypass -File deploy\run_dev.ps1 -Recreate        # rebuild .venv and node_modules
#   powershell -ExecutionPolicy Bypass -File deploy\run_dev.ps1 -SetupOnly       # install only, do not start
#
# Requirements: Python 3.11+ (3.11 matches the Raspberry Pi), Node.js 18.18+ or 20+.
# Data is kept in %LOCALAPPDATA%\FinApp by default - outside OneDrive, whose sync
# can corrupt a SQLite database that is open. Override with -DataDir.
param(
    [switch]$Demo,
    [string]$DataDir = (Join-Path $env:LOCALAPPDATA 'FinApp'),
    [string]$Python = '',
    [switch]$NoProxy,
    [switch]$Recreate,
    [switch]$SetupOnly
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$backend = Join-Path $root 'backend'
$frontend = Join-Path $root 'frontend'
$venv = Join-Path $backend '.venv'
$py = Join-Path $venv 'Scripts\python.exe'
# No double quotes in code passed to python.exe: Windows PowerShell 5.1 strips them from native arguments.
$versionCheck = 'import sys; print(*sys.version_info[:2], sep=chr(46)); sys.exit(0 if sys.version_info >= (3, 11) else 1)'

function Test-Python([string[]]$cmd) {
    # Returns the version string if $cmd runs Python 3.11+, otherwise $null.
    try {
        $exe = $cmd[0]; $rest = @(); if ($cmd.Length -gt 1) { $rest = $cmd[1..($cmd.Length - 1)] }
        $out = & $exe @rest -c $versionCheck 2>$null
        if ($LASTEXITCODE -eq 0) { return "$out".Trim() }
    } catch { }
    return $null
}

function Find-Python {
    $candidates = @()
    if ($Python) {
        if (Test-Path $Python) { $candidates += , @($Python) } else { $candidates += , @('py', "-$Python") }
    } else {
        foreach ($v in '3.11', '3.12', '3.13', '3.14') { $candidates += , @('py', "-$v") }
        $candidates += , @('python'); $candidates += , @('python3')
    }
    foreach ($c in $candidates) {
        $ver = Test-Python $c
        if ($ver) { return @{ Cmd = $c; Version = $ver } }
    }
    return $null
}

# ---------------------------------------------------------------- backend
if ($Recreate -and (Test-Path $venv)) {
    Write-Host '==> Removing backend\.venv'
    Remove-Item $venv -Recurse -Force
}
if ((Test-Path $venv) -and -not (Test-Python @($py))) {
    throw "backend\.venv is broken or was copied from another machine. Re-run with -Recreate."
}
$installBackend = $false
if (-not (Test-Path $py)) {
    $found = Find-Python
    if (-not $found) {
        throw "Python 3.11 or newer was not found. Install it (e.g. 'winget install Python.Python.3.11'), then open a new terminal. To list installed versions: py -0p"
    }
    Write-Host "==> Creating backend\.venv with Python $($found.Version) ($($found.Cmd -join ' '))"
    $exe = $found.Cmd[0]; $rest = @(); if ($found.Cmd.Length -gt 1) { $rest = $found.Cmd[1..($found.Cmd.Length - 1)] }
    & $exe @rest -m venv $venv
    if ($LASTEXITCODE -ne 0) { throw 'Creating the virtual environment failed.' }
    $installBackend = $true
}
if ($installBackend) {
    $proxyArg = @(); if ($NoProxy) { $proxyArg = @('--proxy=') }   # empty proxy = connect directly
    & $py -m pip install --upgrade pip @proxyArg
    & $py -m pip install -r (Join-Path $backend 'requirements-dev.txt') @proxyArg
    if ($LASTEXITCODE -ne 0) {
        Remove-Item $venv -Recurse -Force
        throw 'pip install failed (the half-built .venv was removed). On a network whose proxy refuses pip, re-run with -NoProxy.'
    }
}
Write-Host "    backend Python: $(& $py -c 'import sys; print(sys.version.split()[0])')"

# --------------------------------------------------------------- frontend
$nodeVersion = $null
try { $nodeVersion = (& node --version).TrimStart('v') } catch { }
if (-not $nodeVersion) { throw 'Node.js was not found. Install Node 22 LTS (e.g. "winget install OpenJS.NodeJS.LTS"), then open a new terminal.' }
$parts = $nodeVersion.Split('.') | ForEach-Object { [int]$_ }
if ($parts[0] -lt 18 -or ($parts[0] -eq 18 -and $parts[1] -lt 18) -or $parts[0] -eq 19) {
    throw "Node $nodeVersion is too old. Need 18.18+ or 20+ (22 LTS recommended). With nvm-windows: nvm install 22; nvm use 22"
}
Write-Host "    node: $nodeVersion"

$nodeModules = Join-Path $frontend 'node_modules'
if ($Recreate -and (Test-Path $nodeModules)) {
    Write-Host '==> Removing frontend\node_modules'
    Remove-Item $nodeModules -Recurse -Force
}
if (-not (Test-Path $nodeModules)) {
    Write-Host '==> Installing frontend packages'
    Push-Location $frontend
    try {
        if (Test-Path 'package-lock.json') { npm ci } else { npm install }
        if ($LASTEXITCODE -ne 0) { throw 'npm install failed. Check the npm registry setting (npm config get registry).' }
    } finally { Pop-Location }
}

if ($SetupOnly) {
    Write-Host '==> Setup complete. Run the tests with:  cd backend; .\.venv\Scripts\python.exe -m pytest   and   cd frontend; npm test'
    return
}

# ------------------------------------------------------------------ start
$seed = if ($Demo) { '1' } else { '0' }
$backendCmd = "`$env:FINAPP_DATA_DIR='$DataDir'; `$env:FINAPP_SEED_DEMO='$seed'; & '$py' -m uvicorn app.main:app --reload --port 8000"
Start-Process powershell -WorkingDirectory $backend -ArgumentList '-NoExit', '-Command', $backendCmd
Start-Process powershell -WorkingDirectory $frontend -ArgumentList '-NoExit', '-Command', 'npm run dev'

Write-Host "Backend : http://127.0.0.1:8000/docs  (data in $DataDir)"
Write-Host 'Frontend: http://localhost:5173'
