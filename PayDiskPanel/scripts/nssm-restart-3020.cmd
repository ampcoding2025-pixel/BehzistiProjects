@echo off
title PayDiskPanel NSSM restart :3020
:: Elevate via Windows UAC (not Cursor)
net session >nul 2>&1
if %errorlevel% neq 0 (
  echo Click YES on Windows UAC
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)

set NSSM=C:\Tools\nssm\nssm.exe

echo Current status:
"%NSSM%" status PayDiskPanel

echo Stopping orphan listeners on 3020...
for /f "tokens=5" %%p in ('netstat -ano ^| findstr ":3020" ^| findstr "LISTENING"') do (
  echo   kill PID %%p
  taskkill /F /PID %%p >nul 2>&1
)

echo Restarting NSSM PayDiskPanel (continue if PAUSED, then stop/start)...
"%NSSM%" continue PayDiskPanel >nul 2>&1
"%NSSM%" stop PayDiskPanel
timeout /t 2 /nobreak >nul
"%NSSM%" start PayDiskPanel
timeout /t 4 /nobreak >nul
"%NSSM%" status PayDiskPanel
powershell -NoProfile -Command ^
  "$c=Get-NetTCPConnection -LocalPort 3020 -State Listen -ErrorAction SilentlyContinue; if($c){ 'OK listening PID=' + $c[0].OwningProcess } else { 'NOT listening on :3020' }"
echo.
echo Live: http://10.0.28.31:3020
timeout /t 6
