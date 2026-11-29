$ErrorActionPreference = "Continue"
$script = "C:\Users\m.alipor\BehzistiProjects\PayDiskPanel\scripts\force-redeploy-system.ps1"
$tn = "PayDiskPanel-ForceRedeploy"
schtasks /Delete /TN $tn /F 2>$null | Out-Null
$action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$script`""
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 5)
try {
  Register-ScheduledTask -TaskName $tn -Action $action -Settings $settings -User "SYSTEM" -RunLevel Highest -Force | Out-Null
  Write-Host "Registered as SYSTEM"
} catch {
  Write-Host ("SYSTEM register failed: " + $_.Exception.Message)
  Register-ScheduledTask -TaskName $tn -Action $action -Settings $settings -Force | Out-Null
  Write-Host "Registered as current user"
}
schtasks /Run /TN $tn
Start-Sleep -Seconds 8
if (Test-Path "C:\Users\m.alipor\BehzistiProjects\PayDiskPanel\data\force-redeploy.log") {
  Get-Content "C:\Users\m.alipor\BehzistiProjects\PayDiskPanel\data\force-redeploy.log" -Tail 20
}
Get-NetTCPConnection -LocalPort 3020 -State Listen -ErrorAction SilentlyContinue |
  Format-Table OwningProcess -AutoSize
