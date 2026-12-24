@echo off
REM Restart BehzistiSupportBot after npm run build (run as Administrator)
"C:\Tools\nssm\nssm.exe" restart BehzistiSupportBot
"C:\Tools\nssm\nssm.exe" status BehzistiSupportBot
pause
