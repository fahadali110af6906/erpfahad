# AF Shoes ERP — Phase 30.4 Safe Isolated Manual Test Launcher
# Starts the compiled Electron app strictly in isolated test mode.
# Production data (%APPDATA%\af-shoes-erp) is NEVER touched.

$ErrorActionPreference = "Stop"

$IsolatedDir = "C:\AFERP_PHASE30_4_TEST_DATA"
$ProdDir = Join-Path $env:APPDATA "af-shoes-erp"

if ($IsolatedDir.TrimEnd('\').ToLower() -eq $ProdDir.TrimEnd('\').ToLower()) {
  throw "Refusing to launch: isolated directory matches production directory."
}

if (-not (Test-Path $IsolatedDir)) {
  New-Item -ItemType Directory -Path $IsolatedDir -Force | Out-Null
}
New-Item -ItemType Directory -Path (Join-Path $IsolatedDir "backup-documents") -Force | Out-Null

$env:AF_ERP_DATA_DIR = $IsolatedDir
Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host " AF Shoes ERP - ISOLATED TEST MODE (PHASE 30.4)" -ForegroundColor Cyan
Write-Host " userData / dataDir : $IsolatedDir" -ForegroundColor Green
Write-Host " Database path      : $IsolatedDir\af-shoes-erp.sqlite" -ForegroundColor Green
Write-Host " Backup root        : $IsolatedDir\backup-documents" -ForegroundColor Green
Write-Host " Production (SAFE)  : $ProdDir (NOT USED)" -ForegroundColor Yellow
Write-Host "==========================================================" -ForegroundColor Cyan

Set-Location "C:\erpfahad"
& npx.cmd electron-vite preview -- "--test-data-dir=$IsolatedDir"
