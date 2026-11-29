# Run once as SYSTEM via schtasks to replace the locked :3020 process.
$ErrorActionPreference = "Continue"
$Root = "C:\Users\m.alipor\BehzistiProjects\PayDiskPanel"
$Log = Join-Path $Root "data\force-redeploy.log"
function Log([string]$m) {
  $line = "[{0}] {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $m
  Add-Content -Path $Log -Value $line
  Write-Host $line
}

Log "force-redeploy start"
Get-NetTCPConnection -LocalPort 3020 -State Listen -ErrorAction SilentlyContinue | ForEach-Object {
  Log ("killing listener PID {0}" -f $_.OwningProcess)
  Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue
  cmd /c ("taskkill /F /PID {0}" -f $_.OwningProcess) | Out-Null
}
# Also kill next start / start-lan loops
Get-CimInstance Win32_Process | Where-Object {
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

$env:NODE_ENV = "production"
$env:PATH = "C:\Program Files\nodejs;" + $env:PATH
$node = "C:\Program Files\nodejs\node.exe"
$next = Join-Path $Root "node_modules\next\dist\bin\next"
$out = Join-Path $Root "data\server-out.log"
$err = Join-Path $Root "data\server-err.log"

Log "starting next"
Start-Process -FilePath $node -ArgumentList @($next, "start", "-H", "0.0.0.0", "-p", "3020") `
  -WorkingDirectory $Root -WindowStyle Hidden `
  -RedirectStandardOutput $out -RedirectStandardError $err

Start-Sleep -Seconds 5
$up = Get-NetTCPConnection -LocalPort 3020 -State Listen -ErrorAction SilentlyContinue
if ($up) { Log ("OK listening PID={0}" -f $up[0].OwningProcess) }
else { Log "FAILED — see server-err.log" }
