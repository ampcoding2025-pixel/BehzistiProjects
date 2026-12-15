# Preview deploy on :3021 — does NOT touch NSSM / :3020.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\preview-3021.ps1

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

$Log = Join-Path $Root "data\preview-3021.log"
function Log($m) {
  $line = "[{0}] {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $m
  Add-Content -Path $Log -Value $line -Encoding UTF8
  Write-Host $line
}

New-Item -ItemType Directory -Force -Path (Join-Path $Root "data") | Out-Null
Log "preview-3021 start"

Log "npm run build"
npm run build
if ($LASTEXITCODE -ne 0) {
  Log "build FAILED exit=$LASTEXITCODE"
  exit $LASTEXITCODE
}
Log "build OK"

# Stop whatever holds :3021
Get-NetTCPConnection -LocalPort 3021 -State Listen -ErrorAction SilentlyContinue | ForEach-Object {
  $procId = $_.OwningProcess
  Log "killing :3021 PID $procId"
  Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
}
Start-Sleep -Seconds 2

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
$node = if ($nodeCmd) { $nodeCmd.Source } else { "C:\Program Files\nodejs\node.exe" }
$next = Join-Path $Root "node_modules\next\dist\bin\next"
if (-not (Test-Path $next)) {
  Log "next binary missing: $next"
  exit 1
}

Log "starting next on 0.0.0.0:3021"
Start-Process -FilePath $node -ArgumentList @($next, "start", "-H", "0.0.0.0", "-p", "3021") `
  -WorkingDirectory $Root -WindowStyle Hidden

$ok = $false
for ($i = 0; $i -lt 30; $i++) {
  Start-Sleep -Seconds 1
  $up = Get-NetTCPConnection -LocalPort 3021 -State Listen -ErrorAction SilentlyContinue
  if ($up) {
    $listenPid = $up[0].OwningProcess
    Log "OK listening PID=$listenPid"
    $ok = $true
    break
  }
}
if (-not $ok) {
  Log "FAILED — not listening on :3021"
  exit 1
}

Write-Host "Preview: http://10.0.28.31:3021  (production :3020 untouched)"
