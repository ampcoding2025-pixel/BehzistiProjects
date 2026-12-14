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

echo [1/3] Building snapshot...
call npm run build
if errorlevel 1 (
  echo BUILD FAILED
  pause
  exit /b 1
)

echo [2/3] Restarting NSSM PayDiskPanel...
"%NSSM%" stop PayDiskPanel
timeout /t 2 /nobreak >nul
"%NSSM%" start PayDiskPanel
timeout /t 3 /nobreak >nul
"%NSSM%" status PayDiskPanel

echo [3/3] Done — http://10.0.28.31:3020
timeout /t 8
