@echo off
:: Double-click or run — will prompt UAC, then replace :3020 with the new build.
cd /d "%~dp0.."
echo Stopping anything on port 3020...
for /f "tokens=5" %%p in ('netstat -ano ^| findstr ":3020" ^| findstr "LISTENING"') do (
  echo Killing PID %%p
  taskkill /F /PID %%p >nul 2>&1
)
timeout /t 2 /nobreak >nul
set NODE_ENV=production
set PATH=C:\Program Files\nodejs;%PATH%
echo Starting PayDiskPanel on 0.0.0.0:3020 ...
start "" /B "C:\Program Files\nodejs\node.exe" "node_modules\next\dist\bin\next" start -H 0.0.0.0 -p 3020
timeout /t 4 /nobreak >nul
netstat -ano | findstr ":3020" | findstr "LISTENING"
echo Done. Open http://10.0.28.31:3020/
pause
