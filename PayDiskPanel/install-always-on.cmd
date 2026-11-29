@echo off
cd /d "%~dp0"
echo Building production app...
call npm run build
if errorlevel 1 (
  echo Build failed.
  exit /b 1
)
echo Installing always-on scheduled task...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\install-always-on.ps1"
echo.
echo Done. Other PCs: http://THIS-PC-IP:3020
pause
