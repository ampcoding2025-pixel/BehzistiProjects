#Requires -RunAsAdministrator
$ErrorActionPreference = "Stop"
$SiteName = "chat.behzisti.ir"
$AppPool = "chat-behzisti"
$HostHeader = "chat.behzisti.ir"
$SitePath = "C:\inetpub\chat.behzisti.ir"
$RepoWebConfig = "C:\Users\m.alipor\BehzistiProjects\BehzistiSupportBot\deploy\iis\web.config"
$Appcmd = "$env:windir\system32\inetsrv\appcmd.exe"
$Log = "C:\inetpub\chat-behzisti-install-v2.log"
$Temp = "$env:TEMP\behzisti-iis-msi-v2"
$RewriteMsi = "$Temp\rewrite_amd64.msi"
$ArrMsi = "$Temp\requestRouter_amd64.msi"
$RewriteUrl = "https://download.microsoft.com/download/1/2/8/128E2E22-C1B9-44A4-BE2A-5859ED1D4592/rewrite_amd64_en-US.msi"
$ArrUrl = "https://download.microsoft.com/download/E/9/8/E9849D6A-020E-47E4-9FD0-A023E99B54EB/requestRouter_amd64.msi"

function Write-Log([string]$Message) {
  $line = "[{0}] {1}" -f (Get-Date -Format "s"), $Message
  Write-Host $line
  Add-Content -Path $Log -Value $line -Encoding UTF8
}

function Install-Msi([string]$Path, [string]$Name) {
  Write-Log "Installing MSI $Name from $Path"
  $p = Start-Process -FilePath "msiexec.exe" -ArgumentList "/i `"$Path`" /qn /norestart" -Wait -PassThru
  Write-Log "$Name msiexec exit=$($p.ExitCode)"
  if ($p.ExitCode -ne 0 -and $p.ExitCode -ne 1638 -and $p.ExitCode -ne 3010) {
    throw "Failed to install $Name (exit $($p.ExitCode))"
  }
}

New-Item -ItemType Directory -Force -Path (Split-Path $Log) | Out-Null
New-Item -ItemType Directory -Force -Path $Temp | Out-Null
Write-Log "V2 deploy start for $SiteName"

if (-not (Test-Path $Appcmd)) { throw "appcmd missing" }

if (-not (Test-Path "$env:windir\system32\inetsrv\rewrite.dll")) {
  Write-Log "Downloading URL Rewrite from $RewriteUrl"
  Invoke-WebRequest -Uri $RewriteUrl -OutFile $RewriteMsi -UseBasicParsing
  Install-Msi $RewriteMsi "URL Rewrite"
} else {
  Write-Log "URL Rewrite already present"
}

if (-not (Test-Path "$env:windir\system32\inetsrv\requestRouter.dll")) {
  Write-Log "Downloading ARR from $ArrUrl"
  Invoke-WebRequest -Uri $ArrUrl -OutFile $ArrMsi -UseBasicParsing
  Install-Msi $ArrMsi "ARR"
} else {
  Write-Log "ARR already present"
}

Write-Log "Configure rewrite allowedServerVariables"
& $Appcmd unlock config -section:system.webServer/rewrite/allowedServerVariables | Out-Null
foreach ($var in @("HTTP_X_FORWARDED_PROTO","HTTP_X_FORWARDED_HOST","HTTP_X_FORWARDED_FOR")) {
  $exists = (& $Appcmd list config -section:system.webServer/rewrite/allowedServerVariables) | Select-String -SimpleMatch $var
  if (-not $exists) {
    & $Appcmd set config -section:system.webServer/rewrite/allowedServerVariables /+"[name='$var']" /commit:apphost | Out-Null
  }
}

Write-Log "Enable ARR proxy"
& $Appcmd set config -section:system.webServer/proxy /enabled:"True" /reverseRewriteHostInResponseHeaders:"False" /commit:apphost | Out-Null

New-Item -ItemType Directory -Force -Path $SitePath | Out-Null
Copy-Item -Force $RepoWebConfig "$SitePath\web.config"
Write-Log "web.config copied"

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
  Write-Log "Site exists; set path"
  & $Appcmd set site "/site.name:$SiteName" "-[path='/'].physicalPath:$SitePath" | Out-Null
}
& $Appcmd set app "/app.name:$SiteName/" "/applicationPool:$AppPool" | Out-Null

# Also bind without host header on a high port for local smoke test
$bindings = & $Appcmd list site /name:$SiteName /text:bindings
if ($bindings -notmatch ":8088:") {
  Write-Log "Add smoke binding *:8088:"
  & $Appcmd set site "/site.name:$SiteName" "/+bindings.[protocol='http',bindingInformation='*:8088:']" | Out-Null
}

& $Appcmd start site "/site.name:$SiteName" | Out-Null
Write-Log "Sites:"
& $Appcmd list site | ForEach-Object { Write-Log $_ }
Write-Log "DONE V2"
Set-Content -Path "$SitePath\DEPLOY_OK.txt" -Value "IIS_DEPLOY_OK" -Encoding ASCII
