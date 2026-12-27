# Build the frontend and package a release zip for the Raspberry Pi.
#
#   powershell -ExecutionPolicy Bypass -File deploy\package_release.ps1
#   powershell -ExecutionPolicy Bypass -File deploy\package_release.ps1 -Wheelhouse   # also bundle Linux ARM64 wheels for an offline install
#
# Output: release\finapp-<version>.tar.gz  (contains backend/, frontend/dist/, shared/, deploy/)
param(
    [switch]$Wheelhouse,
    [switch]$SkipTests
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$version = (Select-String -Path backend\app\__init__.py -Pattern '__version__ = "(.+)"').Matches[0].Groups[1].Value
Write-Host "==> Packaging FinApp $version"

Push-Location frontend
try {
    if (Test-Path package-lock.json) { npm ci } else { npm install }
    if ($LASTEXITCODE -ne 0) { throw "npm install failed" }
    if (-not $SkipTests) {
        npm test
        if ($LASTEXITCODE -ne 0) { throw "frontend tests failed" }
    }
    npm run build
    if ($LASTEXITCODE -ne 0) { throw "frontend build failed" }
} finally { Pop-Location }

$stage = Join-Path $root "release\finapp-$version"
if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
New-Item -ItemType Directory -Force $stage | Out-Null

robocopy backend "$stage\backend" /E /NFL /NDL /NJH /NJS /XD __pycache__ .pytest_cache .venv data /XF *.pyc *.db *.db-wal *.db-shm | Out-Null
robocopy frontend\dist "$stage\frontend\dist" /E /NFL /NDL /NJH /NJS | Out-Null
robocopy shared "$stage\shared" /E /NFL /NDL /NJH /NJS | Out-Null
robocopy deploy "$stage\deploy" /E /NFL /NDL /NJH /NJS | Out-Null
Copy-Item README.md $stage
if (Test-Path docs) { robocopy docs "$stage\docs" /E /NFL /NDL /NJH /NJS | Out-Null }

if ($Wheelhouse) {
    Write-Host "==> Downloading Linux ARM64 / Python 3.11 wheels"
    python -m pip download -r backend\requirements.txt -d "$stage\wheelhouse" `
        --platform manylinux2014_aarch64 --platform manylinux_2_17_aarch64 --platform any `
        --python-version 3.11 --implementation cp --only-binary=:all:
    if ($LASTEXITCODE -ne 0) { throw "wheel download failed" }
}

# Shell scripts must keep LF line endings on the Pi.
Get-ChildItem "$stage\deploy" -Filter *.sh | ForEach-Object {
    $text = [IO.File]::ReadAllText($_.FullName) -replace "`r`n", "`n"
    [IO.File]::WriteAllText($_.FullName, $text, (New-Object Text.UTF8Encoding $false))
}

$archive = Join-Path $root "release\finapp-$version.tar.gz"
if (Test-Path $archive) { Remove-Item $archive -Force }
# Windows 10/11 ship tar.exe; a .tar.gz keeps forward-slash paths and unpacks natively on the Pi.
tar.exe -czf $archive -C (Join-Path $root 'release') "finapp-$version"
if ($LASTEXITCODE -ne 0) { throw "tar failed" }
Write-Host "==> Done: $archive"
Write-Host "    Copy it to the Pi (WinSCP, a USB stick, or a network share), then on the Pi:"
Write-Host "      tar -xzf finapp-$version.tar.gz && cd finapp-$version && bash deploy/install_pi.sh"
