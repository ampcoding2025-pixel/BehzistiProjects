#Requires -RunAsAdministrator
<# Install PayDiskPanel Next.js as Windows service (NSSM) on :3020. #>
$ErrorActionPreference = "Stop"
$ServiceName = "PayDiskPanel"
$AppDir = "C:\Users\m.alipor\BehzistiProjects\PayDiskPanel"
$NodeExe = (Get-Command node.exe).Source
$NextJs = Join-Path $AppDir "node_modules\next\dist\bin\next"
$LogDir = "C:\inetpub\paydisk.behzisti.ir\logs"
$NssmExe = "C:\Tools\nssm\nssm.exe"
$Log = "C:\inetpub\paydisk-node-service.log"

function Write-Log([string]$Message) {
  $line = "[{0}] {1}" -f (Get-Date -Format "s"), $Message
  Write-Host $line
  Add-Content -Path $Log -Value $line -Encoding UTF8
}

New-Item -ItemType Directory -Force -Path (Split-Path $Log) | Out-Null
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
Write-Log "Installing Windows service $ServiceName"

if (-not (Test-Path $NssmExe)) { throw "NSSM missing at $NssmExe — install BehzistiSupportBot service first" }
if (-not (Test-Path $NextJs)) { throw "Next.js binary missing — npm install in PayDiskPanel" }
if (-not (Test-Path (Join-Path $AppDir ".next"))) { throw "Build missing — npm run build in PayDiskPanel" }

Get-NetTCPConnection -LocalPort 3020 -State Listen -ErrorAction SilentlyContinue |
  ForEach-Object {
    Write-Log "Stopping PID $($_.OwningProcess) on :3020"
    Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue
  }
Start-Sleep -Seconds 2

if (Get-Service -Name $ServiceName -ErrorAction SilentlyContinue) {
  Write-Log "Removing existing service"
  & $NssmExe stop $ServiceName confirm
  Start-Sleep -Seconds 2
  & $NssmExe remove $ServiceName confirm
  Start-Sleep -Seconds 2
}

Write-Log "Creating service"
& $NssmExe install $ServiceName $NodeExe
& $NssmExe set $ServiceName AppParameters "`"$NextJs`" start -H 0.0.0.0 -p 3020"
& $NssmExe set $ServiceName AppDirectory $AppDir
& $NssmExe set $ServiceName DisplayName "PayDisk Panel (Next.js)"
& $NssmExe set $ServiceName Description "PayDiskPanel Next.js on port 3020 behind IIS ARR"
& $NssmExe set $ServiceName Start SERVICE_AUTO_START
& $NssmExe set $ServiceName AppStdout (Join-Path $LogDir "stdout.log")
& $NssmExe set $ServiceName AppStderr (Join-Path $LogDir "stderr.log")
& $NssmExe set $ServiceName AppRotateFiles 1
& $NssmExe set $ServiceName AppRotateOnline 1
& $NssmExe set $ServiceName AppRotateBytes 10485760
& $NssmExe set $ServiceName AppExit Default Restart
& $NssmExe set $ServiceName AppRestartDelay 5000
& $NssmExe set $ServiceName AppThrottle 10000

$nodeDir = Split-Path $NodeExe
& $NssmExe set $ServiceName AppEnvironmentExtra "PATH=$nodeDir;%SystemRoot%\system32;%SystemRoot%"

Write-Log "Starting service"
& $NssmExe start $ServiceName
Start-Sleep -Seconds 5

$svc = Get-Service -Name $ServiceName
Write-Log "Service status: $($svc.Status)"
$listen = Get-NetTCPConnection -LocalPort 3020 -State Listen -ErrorAction SilentlyContinue
if ($listen) {
  Write-Log "Listening on :3020 PID=$($listen.OwningProcess)"
} else {
  Write-Log "WARNING: nothing on :3020 — see $LogDir\stderr.log"
}

Write-Log "DONE"
Set-Content -Path (Join-Path $LogDir "SERVICE_OK.txt") -Value "SERVICE_OK" -Encoding ASCII
Write-Log "NOTE: For lab SQL Trusted_Connection, set service Log On to your Windows domain account in services.msc if LocalSystem lacks DB rights."
