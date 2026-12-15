$ErrorActionPreference = "Continue"
$script = "C:\Users\m.alipor\BehzistiProjects\PayDiskPanel\scripts\force-redeploy-system.ps1"
$tn = "PayDiskPanel-ForceRedeploy"
$log = "C:\Users\m.alipor\BehzistiProjects\PayDiskPanel\data\force-redeploy.log"

schtasks /Delete /TN $tn /F 2>$null | Out-Null
$action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$script`""
# Build + NSSM restart can exceed 5 minutes
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 20)
try {
  Register-ScheduledTask -TaskName $tn -Action $action -Settings $settings -User "SYSTEM" -RunLevel Highest -Force | Out-Null
  Write-Host "Registered as SYSTEM"
} catch {
  Write-Host ("SYSTEM register failed: " + $_.Exception.Message)
  Register-ScheduledTask -TaskName $tn -Action $action -Settings $settings -Force | Out-Null
  Write-Host "Registered as current user"
}

# Only treat log lines written AFTER this run as success (ignore older OK lines).
$marker = Get-Date
$priorLen = 0
if (Test-Path $log) {
  $priorLen = (Get-Item $log).Length
}

schtasks /Run /TN $tn
Write-Host "Scheduled task started — waiting for new OK/FAILED…"

$deadline = (Get-Date).AddSeconds(60)
$done = $false
$lastStatus = ""
while ((Get-Date) -lt $deadline) {
  Start-Sleep -Seconds 2
  if (-not (Test-Path $log)) { continue }
  $fi = Get-Item $log
  if ($fi.Length -le $priorLen) { continue }
  # Read only new bytes appended after we kicked the task.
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
    $done = $true
    break
  }
  if ($newText -match "FAILED") {
    $lastStatus = "FAILED"
    $done = $true
    break
  }
}

if (Test-Path $log) {
  Get-Content $log -Tail 12
}

# Port can lag the log line by a second — poll listen briefly.
$listenPid = $null
$listenDeadline = (Get-Date).AddSeconds(15)
while ((Get-Date) -lt $listenDeadline) {
  $listen = Get-NetTCPConnection -LocalPort 3020 -State Listen -ErrorAction SilentlyContinue
  if ($listen) {
    $listenPid = $listen[0].OwningProcess
    break
  }
  Start-Sleep -Seconds 1
}

if ($listenPid) {
  Write-Host ("listening PID={0}" -f $listenPid)
} else {
  Write-Host "NOT listening on :3020"
}
if ($lastStatus) {
  Write-Host ("status: {0}" -f $lastStatus)
}
if (-not $done) {
  Write-Host "WARN: no new OK/FAILED line within timeout (check data\server-err.log)"
}
