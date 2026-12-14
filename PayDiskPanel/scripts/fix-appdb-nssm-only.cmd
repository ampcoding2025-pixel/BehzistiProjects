@echo off
title Fix App DB password + NSSM restart
cd /d "%~dp0.."
net session >nul 2>&1
if %errorlevel% neq 0 (
  echo Click YES on Windows UAC
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
set ROOT=C:\Users\m.alipor\BehzistiProjects\PayDiskPanel
set NSSM=C:\Tools\nssm\nssm.exe
cd /d "%ROOT%"
set PATH=C:\Program Files\nodejs;%PATH%

echo [1/2] Fix PayDiskApp password...
"C:\Program Files\nodejs\node.exe" scripts\fix-paydiskapp-password.mjs
if errorlevel 1 ( echo FAILED & pause & exit /b 1 )

echo [2/2] NSSM restart...
for /f "tokens=5" %%p in ('netstat -ano ^| findstr ":3020" ^| findstr "LISTENING"') do taskkill /F /PID %%p >nul 2>&1
"%NSSM%" stop PayDiskPanel
timeout /t 2 /nobreak >nul
"%NSSM%" start PayDiskPanel
timeout /t 5 /nobreak >nul
"%NSSM%" status PayDiskPanel
echo Done http://10.0.28.31:3020
timeout /t 6
