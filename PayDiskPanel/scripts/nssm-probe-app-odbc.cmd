@echo off
:: Run ODBC probe as elevated/SYSTEM-like to match NSSM LocalSystem quirks
net session >nul 2>&1
if %errorlevel% neq 0 (
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
cd /d "C:\Users\m.alipor\BehzistiProjects\PayDiskPanel"
echo Running as elevated user...
whoami
"C:\Program Files\nodejs\node.exe" scripts\probe-app-odbc-raw.mjs > data\odbc-probe-elevated.log 2>&1
type data\odbc-probe-elevated.log
pause
