#Requires -RunAsAdministrator
<# IIS site for PayDiskPanel → reverse proxy to Node :3020 (ARR + URL Rewrite already on this host). #>
$ErrorActionPreference = "Stop"
$SiteName = "PayDiskPanel"
$AppPool = "paydisk-panel"
$HostHeader = "paydisk.behzisti.ir"
$SitePath = "C:\inetpub\paydisk.behzisti.ir"
$RepoWebConfig = Join-Path $PSScriptRoot "web.config"
$Appcmd = "$env:windir\system32\inetsrv\appcmd.exe"
$Log = "C:\inetpub\paydisk-iis-install.log"

function Write-Log([string]$Message) {
  $line = "[{0}] {1}" -f (Get-Date -Format "s"), $Message
  Write-Host $line
  Add-Content -Path $Log -Value $line -Encoding UTF8
}

New-Item -ItemType Directory -Force -Path (Split-Path $Log) | Out-Null
Write-Log "PayDiskPanel IIS deploy start"

if (-not (Test-Path $Appcmd)) { throw "appcmd missing — install IIS first" }
if (-not (Test-Path "$env:windir\system32\inetsrv\rewrite.dll")) {
  throw "URL Rewrite missing — run BehzistiSupportBot deploy/iis installer first"
}

Write-Log "Unlock rewrite server variables"
& $Appcmd unlock config -section:system.webServer/rewrite/allowedServerVariables | Out-Null
foreach ($var in @("HTTP_X_FORWARDED_HOST", "HTTP_X_FORWARDED_FOR", "HTTP_X_FORWARDED_PROTO")) {
  $exists = (& $Appcmd list config -section:system.webServer/rewrite/allowedServerVariables) | Select-String -SimpleMatch $var
  if (-not $exists) {
    & $Appcmd set config -section:system.webServer/rewrite/allowedServerVariables /+"[name='$var']" /commit:apphost | Out-Null
  }
}

Write-Log "Enable ARR proxy"
& $Appcmd set config -section:system.webServer/proxy /enabled:"True" /reverseRewriteHostInResponseHeaders:"False" /commit:apphost | Out-Null

New-Item -ItemType Directory -Force -Path $SitePath | Out-Null
Copy-Item -Force $RepoWebConfig "$SitePath\web.config"

if (-not (& $Appcmd list apppool /name:$AppPool 2>$null)) {
  Write-Log "Create apppool $AppPool"
  & $Appcmd add apppool /name:$AppPool /managedRuntimeVersion:"" /managedPipelineMode:Integrated | Out-Null
}
& $Appcmd set apppool "/apppool.name:$AppPool" /startMode:AlwaysRunning | Out-Null
& $Appcmd start apppool "/apppool.name:$AppPool" | Out-Null

if (-not (& $Appcmd list site /name:$SiteName 2>$null)) {
  Write-Log "Create site $SiteName"
  & $Appcmd add site /name:$SiteName /physicalPath:"$SitePath" /bindings:"http/*:80:$HostHeader" | Out-Null
} else {
  Write-Log "Update site path"
  & $Appcmd set site "/site.name:$SiteName" "-[path='/'].physicalPath:$SitePath" | Out-Null
}
& $Appcmd set app "/app.name:$SiteName/" "/applicationPool:$AppPool" | Out-Null

$bindings = & $Appcmd list site /name:$SiteName /text:bindings
if ($bindings -notmatch ":8089:") {
  Write-Log "Add smoke binding *:8089:"
  & $Appcmd set site "/site.name:$SiteName" "/+bindings.[protocol='http',bindingInformation='*:8089:']" | Out-Null
}
if ($bindings -notmatch [regex]::Escape("*:80:$HostHeader")) {
  Write-Log "Add host binding *:80:$HostHeader"
  & $Appcmd set site "/site.name:$SiteName" "/+bindings.[protocol='http',bindingInformation='*:80:$HostHeader']" | Out-Null
}

& $Appcmd start site "/site.name:$SiteName" | Out-Null
Write-Log "Sites:"
& $Appcmd list site | ForEach-Object { Write-Log $_ }
Write-Log "DONE"
Set-Content -Path "$SitePath\DEPLOY_OK.txt" -Value "IIS_DEPLOY_OK" -Encoding ASCII
