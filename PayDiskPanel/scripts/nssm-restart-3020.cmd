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

echo Stopping orphan listeners on 3020...
for /f "tokens=5" %%p in ('netstat -ano ^| findstr ":3020" ^| findstr "LISTENING"') do (
  taskkill /F /PID %%p >nul 2>&1
)

echo Restarting NSSM PayDiskPanel...
"%NSSM%" stop PayDiskPanel
timeout /t 2 /nobreak >nul
"%NSSM%" continue PayDiskPanel >nul 2>&1
"%NSSM%" start PayDiskPanel
timeout /t 4 /nobreak >nul
"%NSSM%" status PayDiskPanel
echo.
echo Live: http://10.0.28.31:3020
timeout /t 6
