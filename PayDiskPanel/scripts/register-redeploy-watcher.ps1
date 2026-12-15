# One-time admin setup: SYSTEM task every 1 minute checks for data\redeploy.request
# Run from elevated PowerShell:
#   cd C:\Users\m.alipor\BehzistiProjects\PayDiskPanel
#   powershell -ExecutionPolicy Bypass -File .\scripts\register-redeploy-watcher.ps1
$ErrorActionPreference = "Continue"
$script = "C:\Users\m.alipor\BehzistiProjects\PayDiskPanel\scripts\watch-redeploy-request.ps1"
$tn = "PayDiskPanel-RedeployWatcher"

if (-not (Test-Path $script)) {
  Write-Host "Missing script: $script"
  exit 1
}

# Delete if present (ignore missing)
cmd /c "schtasks /Delete /TN `"$tn`" /F >nul 2>&1"

$tr = "powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$script`""
cmd /c "schtasks /Create /TN `"$tn`" /SC MINUTE /MO 1 /RU SYSTEM /RL HIGHEST /F /TR `"$tr`""
if ($LASTEXITCODE -ne 0) {
  Write-Host "Create failed (exit $LASTEXITCODE)."
  Write-Host "Open PowerShell as Administrator, cd to PayDiskPanel, run this script again."
  exit 1
}

Write-Host "Registered $tn as SYSTEM (every 1 minute)."
Write-Host "Agent redeploy = write data\redeploy.request"
cmd /c "schtasks /Run /TN `"$tn`""
Write-Host "Watcher started once now — check data\force-redeploy.log for OK listening."
