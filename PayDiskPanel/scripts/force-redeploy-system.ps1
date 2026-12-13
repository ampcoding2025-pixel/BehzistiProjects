# Run elevated (or via SYSTEM task). Always replace listener on :3020 only.
$ErrorActionPreference = "Continue"
$Watch = "C:\Users\m.alipor\BehzistiProjects\PayDiskPanel\scripts\redeploy-watch-3020.ps1"
& powershell -NoProfile -ExecutionPolicy Bypass -File $Watch -Once
exit $LASTEXITCODE
