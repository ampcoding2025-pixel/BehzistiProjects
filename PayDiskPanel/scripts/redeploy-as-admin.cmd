@echo off
:: Self-elevates via Windows UAC — kill :3020 and start latest build. No Cursor RunAs.
cd /d "%~dp0.."
net session >nul 2>&1
if %errorlevel% neq 0 (
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs -Wait"
  exit /b
)
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0force-redeploy-system.ps1"
exit /b %ERRORLEVEL%
