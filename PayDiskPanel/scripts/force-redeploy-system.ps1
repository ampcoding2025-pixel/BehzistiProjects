# Run as SYSTEM via schtasks: build + NSSM restart (or next start fallback).
$ErrorActionPreference = "Continue"
$Root = "C:\Users\m.alipor\BehzistiProjects\PayDiskPanel"
$Log = Join-Path $Root "data\force-redeploy.log"
$Nssm = "C:\Tools\nssm\nssm.exe"
$Svc = "PayDiskPanel"

function Log([string]$m) {
  $line = "[{0}] {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $m
  Add-Content -Path $Log -Value $line -ErrorAction SilentlyContinue
  Write-Host $line
}

Log "force-redeploy start"
Set-Location $Root
$env:NODE_ENV = "production"
$env:PATH = "C:\Program Files\nodejs;" + $env:PATH
$npm = "C:\Program Files\nodejs\npm.cmd"
$node = "C:\Program Files\nodejs\node.exe"

# --- build (so agent only needs schtasks /Run) ---
Log "npm run build"
$build = Start-Process -FilePath $npm -ArgumentList @("run", "build") `
  -WorkingDirectory $Root -Wait -PassThru -NoNewWindow `
  -RedirectStandardOutput (Join-Path $Root "data\build-out.log") `
  -RedirectStandardError (Join-Path $Root "data\build-err.log")
if ($build.ExitCode -ne 0) {
  Log ("FAILED build exit={0} — see data\build-err.log" -f $build.ExitCode)
  exit 1
}
Log "build OK"

# --- clear orphans on :3020 ---
Get-NetTCPConnection -LocalPort 3020 -State Listen -ErrorAction SilentlyContinue | ForEach-Object {
  Log ("killing listener PID {0}" -f $_.OwningProcess)
  Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue
  cmd /c ("taskkill /F /PID {0}" -f $_.OwningProcess) | Out-Null
}
Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
  $_.CommandLine -and (
    $_.CommandLine -match "next.*3020" -or
    $_.CommandLine -match "start-lan" -or
    $_.CommandLine -match "run-service"
  )
} | ForEach-Object {
  Log ("killing related PID {0}" -f $_.ProcessId)
  Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
}
Start-Sleep -Seconds 2

# --- prefer NSSM (handles SERVICE_PAUSED) ---
$usedNssm = $false
if (Test-Path $Nssm) {
  $st = & $Nssm status $Svc 2>$null
  Log ("nssm status before: {0}" -f $st)
  if ($LASTEXITCODE -eq 0 -or "$st" -match "SERVICE_") {
    $usedNssm = $true
    & $Nssm continue $Svc 2>$null | Out-Null
    & $Nssm stop $Svc 2>$null | Out-Null
    Start-Sleep -Seconds 2
    & $Nssm start $Svc 2>$null | Out-Null
    Start-Sleep -Seconds 4
    $st2 = & $Nssm status $Svc 2>$null
    Log ("nssm status after: {0}" -f $st2)
  }
}

if (-not $usedNssm) {
  $next = Join-Path $Root "node_modules\next\dist\bin\next"
  $out = Join-Path $Root "data\server-out.log"
  $err = Join-Path $Root "data\server-err.log"
  Log "starting next (no NSSM)"
  Start-Process -FilePath $node -ArgumentList @($next, "start", "-H", "0.0.0.0", "-p", "3020") `
    -WorkingDirectory $Root -WindowStyle Hidden `
    -RedirectStandardOutput $out -RedirectStandardError $err
  Start-Sleep -Seconds 5
}

$deadline = (Get-Date).AddSeconds(30)
$up = $null
while ((Get-Date) -lt $deadline) {
  $up = Get-NetTCPConnection -LocalPort 3020 -State Listen -ErrorAction SilentlyContinue
  if ($up) { break }
  Start-Sleep -Seconds 1
}
if ($up) { Log ("OK listening PID={0}" -f $up[0].OwningProcess) }
else { Log "FAILED — not listening on :3020 (see build/server logs)" }
