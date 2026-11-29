# Install PayDiskPanel as an always-on Windows Scheduled Task.
# Runs at startup, restarts on failure, survives logoff.
# Requires: run PowerShell as the deploying user (Admin recommended for Startup trigger).

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
if (-not (Test-Path (Join-Path $Root "package.json"))) {
  throw "PayDiskPanel root not found at $Root"
}

$TaskName = "PayDiskPanel-3020"
$Node = "C:\Program Files\nodejs\node.exe"
$NextBin = Join-Path $Root "node_modules\next\dist\bin\next"
$DataDir = Join-Path $Root "data"
$Log = Join-Path $DataDir "service.log"
$Wrapper = Join-Path $DataDir "run-service.cmd"

if (-not (Test-Path $Node)) { throw "Node not found: $Node" }
if (-not (Test-Path $NextBin)) { throw "Next.js not built/installed. Run npm ci && npm run build first." }
New-Item -ItemType Directory -Force -Path $DataDir | Out-Null

# Wrapper: restart loop + logging (detached from interactive desktop)
@"
@echo off
cd /d "$Root"
set PATH=C:\Program Files\nodejs;%PATH%
set NODE_ENV=production
if not exist data mkdir data
:loop
echo [%date% %time%] starting PayDiskPanel 0.0.0.0:3020>> data\service.log
"$Node" "$NextBin" start -H 0.0.0.0 -p 3020 >> data\service.log 2>&1
echo [%date% %time%] exited ERRORLEVEL=%ERRORLEVEL% — restart in 3s>> data\service.log
timeout /t 3 /nobreak >nul
goto loop
"@ | Set-Content -Path $Wrapper -Encoding ASCII

# Remove old task if present
cmd /c "schtasks /Delete /TN $TaskName /F >nul 2>&1"

# Run whether user is logged on or not is ideal, but needs password.
# Fallback: At logon for current user + ONSTART if we have admin.
$user = "$env:USERDOMAIN\$env:USERNAME"

$action = New-ScheduledTaskAction -Execute "cmd.exe" -Argument "/c `"$Wrapper`"" -WorkingDirectory $Root
$settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -StartWhenAvailable `
  -RestartCount 999 `
  -RestartInterval (New-TimeSpan -Minutes 1) `
  -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -MultipleInstances IgnoreNew

$triggers = @(
  (New-ScheduledTaskTrigger -AtStartup),
  (New-ScheduledTaskTrigger -AtLogOn -User $user)
)

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).
  IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)

if ($isAdmin) {
  # SYSTEM + AtStartup survives logoff and reboot (true always-on).
  Register-ScheduledTask `
    -TaskName $TaskName `
    -Action $action `
    -Trigger (New-ScheduledTaskTrigger -AtStartup) `
    -Settings $settings `
    -User "SYSTEM" `
    -RunLevel Highest `
    -Force | Out-Null
  Write-Host "Registered task '$TaskName' as SYSTEM at startup (survives logoff)."
} else {
  Register-ScheduledTask `
    -TaskName $TaskName `
    -Action $action `
    -Trigger (New-ScheduledTaskTrigger -AtLogOn -User $user) `
    -Settings $settings `
    -User $user `
    -Force | Out-Null
  Write-Host "Registered task '$TaskName' (AtLogOn only)."
  Write-Host "IMPORTANT: Right-click install-always-on.cmd -> Run as administrator"
  Write-Host "           so the service survives logoff and reboot."
}

# Start now
schtasks /Run /TN $TaskName | Out-Null
Start-Sleep -Seconds 4

$listening = netstat -ano | Select-String ":3020\s+.*LISTENING"
if ($listening) {
  Write-Host "OK — listening on :3020"
  Write-Host $listening
} else {
  Write-Host "WARN — :3020 not listening yet. Check $Log"
  if (Test-Path $Log) { Get-Content $Log -Tail 30 }
}

Write-Host ""
Write-Host "Manage:"
Write-Host "  schtasks /Run /TN $TaskName"
Write-Host "  schtasks /End /TN $TaskName"
Write-Host "  schtasks /Delete /TN $TaskName /F"
Write-Host "Log: $Log"
