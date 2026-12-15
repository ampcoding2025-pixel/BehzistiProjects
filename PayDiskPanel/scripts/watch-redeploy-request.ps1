# SYSTEM poller: if data\redeploy.request exists, run force-redeploy-system.ps1 and remove the flag.
# Register once (admin): register-redeploy-watcher.ps1
$ErrorActionPreference = "Continue"
$Root = "C:\Users\m.alipor\BehzistiProjects\PayDiskPanel"
$Flag = Join-Path $Root "data\redeploy.request"
$Lock = Join-Path $Root "data\redeploy.lock"
$WatchLog = Join-Path $Root "data\redeploy-watch.log"
$Deploy = Join-Path $Root "scripts\force-redeploy-system.ps1"

function WLog([string]$m) {
  $line = "[{0}] {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $m
  Add-Content -Path $WatchLog -Value $line -ErrorAction SilentlyContinue
}

if (-not (Test-Path $Flag)) { exit 0 }
if (Test-Path $Lock) {
  $age = (Get-Date) - (Get-Item $Lock).LastWriteTime
  if ($age.TotalMinutes -lt 20) {
    WLog "skip — redeploy already in progress (lock)"
    exit 0
  }
  Remove-Item $Lock -Force -ErrorAction SilentlyContinue
}

try {
  "running" | Set-Content -Path $Lock -Encoding ascii
  WLog "flag found — starting force-redeploy-system.ps1"
  Remove-Item $Flag -Force -ErrorAction SilentlyContinue
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $Deploy
  WLog ("force-redeploy exit={0}" -f $LASTEXITCODE)
} catch {
  WLog ("error: " + $_.Exception.Message)
} finally {
  Remove-Item $Lock -Force -ErrorAction SilentlyContinue
}
