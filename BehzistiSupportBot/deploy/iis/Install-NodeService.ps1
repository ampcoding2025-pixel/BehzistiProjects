#Requires -RunAsAdministrator
<#
  Install BehzistiSupportBot Next.js as a Windows service via NSSM.
  Auto-start + restart on failure. IIS continues to reverse-proxy to :3030.
#>
$ErrorActionPreference = "Stop"
$ServiceName = "BehzistiSupportBot"
$AppDir = "C:\Users\m.alipor\BehzistiProjects\BehzistiSupportBot"
$NodeExe = (Get-Command node.exe).Source
$NextJs = Join-Path $AppDir "node_modules\next\dist\bin\next"
$LogDir = "C:\inetpub\chat.behzisti.ir\logs"
$NssmDir = "C:\Tools\nssm"
$NssmExe = Join-Path $NssmDir "nssm.exe"
$NssmZip = Join-Path $env:TEMP "nssm-2.24.zip"
$NssmUrl = "https://nssm.cc/release/nssm-2.24.zip"
$Log = "C:\inetpub\chat-behzisti-node-service.log"

function Write-Log([string]$Message) {
  $line = "[{0}] {1}" -f (Get-Date -Format "s"), $Message
  Write-Host $line
  Add-Content -Path $Log -Value $line -Encoding UTF8
}

New-Item -ItemType Directory -Force -Path (Split-Path $Log) | Out-Null
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
New-Item -ItemType Directory -Force -Path $NssmDir | Out-Null
Write-Log "Installing Windows service $ServiceName"

if (-not (Test-Path $NextJs)) {
  throw "Next.js binary missing at $NextJs — run npm install && npm run build first"
}
if (-not (Test-Path (Join-Path $AppDir ".next"))) {
  throw "Build output missing (.next) — run npm run build first"
}

# Install NSSM if needed
if (-not (Test-Path $NssmExe)) {
  Write-Log "Downloading NSSM from $NssmUrl"
  Invoke-WebRequest -Uri $NssmUrl -OutFile $NssmZip -UseBasicParsing
  $extract = Join-Path $env:TEMP "nssm-extract"
  if (Test-Path $extract) { Remove-Item -Recurse -Force $extract }
  Expand-Archive -Path $NssmZip -DestinationPath $extract -Force
  $src = Get-ChildItem -Path $extract -Recurse -Filter nssm.exe |
    Where-Object { $_.FullName -match '\\win64\\nssm\.exe$' } |
    Select-Object -First 1
  if (-not $src) { throw "nssm.exe (win64) not found in zip" }
  Copy-Item -Force $src.FullName $NssmExe
  Write-Log "NSSM installed at $NssmExe"
} else {
  Write-Log "NSSM already present"
}

# Stop anything currently holding :3030 (manual npm/node starts)
Get-NetTCPConnection -LocalPort 3030 -State Listen -ErrorAction SilentlyContinue |
  ForEach-Object {
    Write-Log "Stopping PID $($_.OwningProcess) on :3030"
    Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue
  }
Start-Sleep -Seconds 2

$existing = Get-Service -Name $ServiceName -ErrorAction SilentlyContinue
if ($existing) {
  Write-Log "Removing existing service $ServiceName"
  & $NssmExe stop $ServiceName confirm
  Start-Sleep -Seconds 2
  & $NssmExe remove $ServiceName confirm
  Start-Sleep -Seconds 2
}

Write-Log "Creating service $ServiceName"
# Application = node.exe ; parameters = next start ...
& $NssmExe install $ServiceName $NodeExe
& $NssmExe set $ServiceName AppParameters "`"$NextJs`" start -H 0.0.0.0 -p 3030"
& $NssmExe set $ServiceName AppDirectory $AppDir
& $NssmExe set $ServiceName DisplayName "Behzisti Support Bot (Next.js)"
& $NssmExe set $ServiceName Description "Behzisti Management AI Assistant - Next.js on port 3030 behind IIS ARR"
& $NssmExe set $ServiceName Start SERVICE_AUTO_START
& $NssmExe set $ServiceName AppStdout (Join-Path $LogDir "stdout.log")
& $NssmExe set $ServiceName AppStderr (Join-Path $LogDir "stderr.log")
& $NssmExe set $ServiceName AppRotateFiles 1
& $NssmExe set $ServiceName AppRotateOnline 1
& $NssmExe set $ServiceName AppRotateBytes 10485760
& $NssmExe set $ServiceName AppExit Default Restart
& $NssmExe set $ServiceName AppRestartDelay 5000
& $NssmExe set $ServiceName AppThrottle 10000

# Ensure PATH includes Node for any child tooling
$nodeDir = Split-Path $NodeExe
& $NssmExe set $ServiceName AppEnvironmentExtra "PATH=$nodeDir;%SystemRoot%\system32;%SystemRoot%"

Write-Log "Starting service"
& $NssmExe start $ServiceName
Start-Sleep -Seconds 4

$svc = Get-Service -Name $ServiceName
Write-Log "Service status: $($svc.Status)"
$listen = Get-NetTCPConnection -LocalPort 3030 -State Listen -ErrorAction SilentlyContinue
if ($listen) {
  Write-Log "Listening on :3030 PID=$($listen.OwningProcess)"
} else {
  Write-Log "WARNING: nothing listening on :3030 yet — check $LogDir\stderr.log"
}

Write-Log "DONE"
Set-Content -Path (Join-Path $LogDir "SERVICE_OK.txt") -Value "SERVICE_OK" -Encoding ASCII
