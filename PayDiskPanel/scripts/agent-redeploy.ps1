# Lightweight trigger for the agent: no Register-ScheduledTask, no UAC.
# Requires task PayDiskPanel-ForceRedeploy already registered as SYSTEM
# (run register-and-run-force-redeploy.ps1 once as admin if missing).
$ErrorActionPreference = "Continue"
$tn = "PayDiskPanel-ForceRedeploy"
$log = "C:\Users\m.alipor\BehzistiProjects\PayDiskPanel\data\force-redeploy.log"

$q = schtasks /Query /TN $tn 2>&1
if ($LASTEXITCODE -ne 0) {
  Write-Host "Task missing. Once as admin run:"
  Write-Host "  powershell -ExecutionPolicy Bypass -File .\scripts\register-and-run-force-redeploy.ps1"
  exit 1
}

$priorLen = 0
if (Test-Path $log) { $priorLen = (Get-Item $log).Length }

Write-Host "Triggering $tn (SYSTEM build + NSSM/next restart)…"
schtasks /Run /TN $tn | Out-Host
if ($LASTEXITCODE -ne 0) {
  Write-Host "schtasks /Run failed"
  exit 1
}

# Build can take several minutes
$deadline = (Get-Date).AddMinutes(12)
$lastStatus = ""
while ((Get-Date) -lt $deadline) {
  Start-Sleep -Seconds 3
  if (-not (Test-Path $log)) { continue }
  $fi = Get-Item $log
  if ($fi.Length -le $priorLen) { continue }
  $fs = [System.IO.File]::Open($log, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::ReadWrite)
  try {
    $fs.Position = $priorLen
    $sr = New-Object System.IO.StreamReader($fs)
    $newText = $sr.ReadToEnd()
    $sr.Close()
  } finally {
    $fs.Close()
  }
  if ($newText -match "OK listening PID=(\d+)") {
    $lastStatus = $Matches[0]
    Write-Host $lastStatus
    if (Test-Path $log) { Get-Content $log -Tail 15 }
    exit 0
  }
  if ($newText -match "FAILED") {
    Write-Host "FAILED"
    if (Test-Path $log) { Get-Content $log -Tail 20 }
    exit 1
  }
}

Write-Host "TIMEOUT waiting for OK"
if (Test-Path $log) { Get-Content $log -Tail 20 }
exit 1
