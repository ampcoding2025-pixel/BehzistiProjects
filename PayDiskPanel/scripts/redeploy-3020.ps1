$ErrorActionPreference = "Continue"
Write-Host "Inspect PID on :3020..."
$conns = Get-NetTCPConnection -LocalPort 3020 -State Listen -ErrorAction SilentlyContinue
foreach ($c in $conns) {
  $procId = $c.OwningProcess
  $p = Get-CimInstance Win32_Process -Filter "ProcessId=$procId" -ErrorAction SilentlyContinue
  Write-Host "PID=$procId Name=$($p.Name) Parent=$($p.ParentProcessId)"
  Write-Host "CMD=$($p.CommandLine)"
  Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
  if ($p.ParentProcessId) {
    Stop-Process -Id $p.ParentProcessId -Force -ErrorAction SilentlyContinue
  }
}

# End scheduled task if any
schtasks /End /TN "PayDiskPanel-3020" 2>$null | Out-Null
Start-Sleep -Seconds 2

$still = Get-NetTCPConnection -LocalPort 3020 -State Listen -ErrorAction SilentlyContinue
if ($still) {
  Write-Host "STILL LISTENING — trying taskkill"
  foreach ($c in $still) {
    cmd /c "taskkill /F /PID $($c.OwningProcess)" | Out-Host
  }
  Start-Sleep -Seconds 2
}

$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root
$env:NODE_ENV = "production"
$env:PATH = "C:\Program Files\nodejs;" + $env:PATH

if (-not (Test-Path "data")) { New-Item -ItemType Directory -Path "data" | Out-Null }

Write-Host "Starting next start..."
$node = "C:\Program Files\nodejs\node.exe"
$next = Join-Path $Root "node_modules\next\dist\bin\next"
Start-Process -FilePath $node -ArgumentList @($next, "start", "-H", "0.0.0.0", "-p", "3020") `
  -WorkingDirectory $Root `
  -WindowStyle Hidden `
  -RedirectStandardOutput (Join-Path $Root "data\server-out.log") `
  -RedirectStandardError (Join-Path $Root "data\server-err.log")

Start-Sleep -Seconds 5
$up = Get-NetTCPConnection -LocalPort 3020 -State Listen -ErrorAction SilentlyContinue
if ($up) {
  Write-Host "OK :3020 PID=$($up.OwningProcess)"
} else {
  Write-Host "FAILED to start"
  if (Test-Path "data\server-err.log") { Get-Content "data\server-err.log" -Tail 30 }
}
