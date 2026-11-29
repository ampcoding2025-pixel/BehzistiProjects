@echo off
cd /d "%~dp0"
set PATH=C:\Program Files\nodejs;%PATH%
if not exist data mkdir data
for /f "tokens=*" %%v in ('node -v 2^>nul') do echo [%date% %time%] node %%v>> data\server.log
:loop
echo [%date% %time%] starting PayDiskPanel on 0.0.0.0:3020>> data\server.log
"C:\Program Files\nodejs\node.exe" node_modules\next\dist\bin\next start -H 0.0.0.0 -p 3020 >> data\server.log 2>&1
echo [%date% %time%] exited with %ERRORLEVEL% — restarting in 2s>> data\server.log
timeout /t 2 /nobreak >nul
goto loop
