@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Install-IisSite.ps1"
echo EXITCODE=%ERRORLEVEL%
pause
