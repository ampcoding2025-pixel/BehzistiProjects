$ErrorActionPreference = "Continue"
Get-NetTCPConnection -LocalPort 8090 -State Listen -ErrorAction SilentlyContinue | ForEach-Object {
  $procId = $_.OwningProcess
  Write-Host "Killing PID $procId"
  Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
  cmd /c "taskkill /F /PID $procId" | Out-Null
}
Start-Sleep -Seconds 2
$left = Get-NetTCPConnection -LocalPort 8090 -State Listen -ErrorAction SilentlyContinue
if ($left) { Write-Host "STILL LISTENING"; $left | Format-Table OwningProcess } else { Write-Host "8090 free" }
