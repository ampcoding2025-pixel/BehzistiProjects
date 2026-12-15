@echo off
title PayDiskPanel NSSM redeploy :3020
cd /d "%~dp0.."

:: Elevate via Windows UAC (not Cursor) — click Yes when asked.
net session >nul 2>&1
if %errorlevel% neq 0 (
  echo.
  echo  Click YES on the Windows UAC prompt
  echo.
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)

set NSSM=C:\Tools\nssm\nssm.exe
set ROOT=C:\Users\m.alipor\BehzistiProjects\PayDiskPanel
cd /d "%ROOT%"

echo [1/4] Building snapshot...
call npm run build
if errorlevel 1 (
  echo BUILD FAILED
  pause
  exit /b 1
)

echo [2/4] Clearing orphan :3020 listeners...
for /f "tokens=5" %%p in ('netstat -ano ^| findstr ":3020" ^| findstr "LISTENING"') do (
  echo   kill PID %%p
  taskkill /F /PID %%p >nul 2>&1
)

echo [3/4] Restarting NSSM PayDiskPanel (handles PAUSED)...
:: If SERVICE_PAUSED, stop alone can stick — continue first, then stop/start.
"%NSSM%" continue PayDiskPanel >nul 2>&1
"%NSSM%" stop PayDiskPanel
timeout /t 2 /nobreak >nul
"%NSSM%" start PayDiskPanel
timeout /t 4 /nobreak >nul
"%NSSM%" status PayDiskPanel

echo [4/4] Listen check...
powershell -NoProfile -Command ^
  "$c=Get-NetTCPConnection -LocalPort 3020 -State Listen -ErrorAction SilentlyContinue; if($c){ 'OK listening PID=' + $c[0].OwningProcess } else { 'NOT listening on :3020' }"

echo.
echo Live: http://10.0.28.31:3020
timeout /t 8
