$ErrorActionPreference = "Continue"
$TaskName = "PayDiskPanel-3020"
schtasks /End /TN $TaskName 2>$null | Out-Null
schtasks /Delete /TN $TaskName /F 2>$null | Out-Null
Write-Host "Removed scheduled task '$TaskName' (if it existed)."

# Best-effort stop whatever holds 3020
$lines = netstat -ano | Select-String ":3020\s+.*LISTENING"
foreach ($l in $lines) {
  if ($l -match "\s(\d+)\s*$") {
    $procId = [int]$Matches[1]
    Write-Host "Stopping PID $procId on :3020"
    taskkill /F /PID $procId 2>$null | Out-Null
  }
}
