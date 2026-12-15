# Safe for agent: only writes a flag file. SYSTEM watcher does the real restart.
$Root = "C:\Users\m.alipor\BehzistiProjects\PayDiskPanel"
$Flag = Join-Path $Root "data\redeploy.request"
New-Item -ItemType Directory -Force -Path (Join-Path $Root "data") | Out-Null
@(
  "requestedAt=$(Get-Date -Format o)"
  "by=agent"
) | Set-Content -Path $Flag -Encoding ascii
Write-Host "Redeploy requested → $Flag"
Write-Host "Watcher will build+restart within ~1 minute (task PayDiskPanel-RedeployWatcher)."
