#Requires -RunAsAdministrator
<#
.SYNOPSIS
  Deploy BehzistiSupportBot behind IIS (ARR reverse proxy → Node on :3030).
  Installs URL Rewrite + ARR from Microsoft MSI downloads (no winget wait).
#>
$ErrorActionPreference = "Stop"
$SiteName = "chat.behzisti.ir"
$AppPool = "chat-behzisti"
$HostHeader = "chat.behzisti.ir"
$SitePath = "C:\inetpub\chat.behzisti.ir"
$RepoWebConfig = Join-Path $PSScriptRoot "web.config"
$Appcmd = Join-Path $env:windir "system32\inetsrv\appcmd.exe"
$Log = "C:\inetpub\chat.behzisti.ir-install.log"
$Temp = Join-Path $env:TEMP "behzisti-iis-msi"
$RewriteMsi = Join-Path $Temp "rewrite_amd64.msi"
$ArrMsi = Join-Path $Temp "requestRouter_amd64.msi"

# Official Microsoft packages
$RewriteUrl = "https://download.microsoft.com/download/1/2/8/128E2E22-C1B9-44A4-BE2A-5859ED1D4592/rewrite_amd64_en-US.msi"
$ArrUrl = "https://download.microsoft.com/download/E/9/8/E9849D6A-020E-47E4-9FD0-A023E99B54EB/requestRouter_amd64.msi"

function Write-Log([string]$Message) {
  $line = "[{0}] {1}" -f (Get-Date -Format "s"), $Message
  Write-Host $line
  Add-Content -Path $Log -Value $line -Encoding UTF8
}

function Test-RewriteInstalled {
  return Test-Path (Join-Path $env:windir "system32\inetsrv\rewrite.dll")
}

function Test-ArrInstalled {
  return Test-Path (Join-Path $env:windir "system32\inetsrv\requestRouter.dll")
}

function Install-Msi([string]$Path, [string]$Name) {
  Write-Log "Installing MSI $Name"
  $p = Start-Process -FilePath "msiexec.exe" -ArgumentList @("/i", "`"$Path`"", "/qn", "/norestart") -Wait -PassThru
  Write-Log "$Name msiexec exit=$($p.ExitCode)"
  if ($p.ExitCode -ne 0 -and $p.ExitCode -ne 1638 -and $p.ExitCode -ne 3010) {
    throw "Failed to install $Name (exit $($p.ExitCode))"
  }
}

try {
  New-Item -ItemType Directory -Force -Path (Split-Path $Log) | Out-Null
  New-Item -ItemType Directory -Force -Path $Temp | Out-Null
  Write-Log "Starting IIS deploy for $SiteName"

  # Stop hung winget installs from a previous attempt
  Get-Process winget -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue

  if (-not (Test-Path $Appcmd)) { throw "appcmd.exe not found — IIS Web Server role missing" }

  if (-not (Test-RewriteInstalled)) {
    Write-Log "Downloading URL Rewrite"
    Invoke-WebRequest -Uri $RewriteUrl -OutFile $RewriteMsi -UseBasicParsing
    Install-Msi $RewriteMsi "URL Rewrite"
  } else {
    Write-Log "URL Rewrite already installed"
  }

  if (-not (Test-ArrInstalled)) {
    Write-Log "Downloading ARR"
    Invoke-WebRequest -Uri $ArrUrl -OutFile $ArrMsi -UseBasicParsing
    Install-Msi $ArrMsi "ARR"
  } else {
    Write-Log "ARR already installed"
  }

  Write-Log "Unlocking rewrite serverVariables"
  & $Appcmd unlock config -section:system.webServer/rewrite/allowedServerVariables 2>$null | Out-Null
  foreach ($var in @("HTTP_X_FORWARDED_PROTO", "HTTP_X_FORWARDED_HOST", "HTTP_X_FORWARDED_FOR")) {
    $exists = (& $Appcmd list config -section:system.webServer/rewrite/allowedServerVariables) |
      Select-String -SimpleMatch $var
    if (-not $exists) {
      & $Appcmd set config -section:system.webServer/rewrite/allowedServerVariables /+"[name='$var']" /commit:apphost | Out-Null
    }
  }

  Write-Log "Enabling ARR proxy"
  & $Appcmd set config -section:system.webServer/proxy /enabled:"True" /reverseRewriteHostInResponseHeaders:"False" /commit:apphost | Out-Null

  New-Item -ItemType Directory -Force -Path $SitePath | Out-Null
  Copy-Item -Force $RepoWebConfig (Join-Path $SitePath "web.config")
  Write-Log "Copied web.config to $SitePath"

  $poolList = & $Appcmd list apppool /name:$AppPool 2>$null
  if (-not $poolList) {
    Write-Log "Creating app pool $AppPool"
    & $Appcmd add apppool /name:$AppPool /managedRuntimeVersion:"" /managedPipelineMode:Integrated | Out-Null
  }
  & $Appcmd set apppool /apppool.name:$AppPool /startMode:AlwaysRunning | Out-Null
  & $Appcmd start apppool /apppool.name:$AppPool | Out-Null

  $siteList = & $Appcmd list site /name:$SiteName 2>$null
  if (-not $siteList) {
    Write-Log "Creating site $SiteName"
    & $Appcmd add site /name:$SiteName /physicalPath:$SitePath /bindings:"http/*:80:$HostHeader" | Out-Null
  } else {
    Write-Log "Updating existing site $SiteName"
    & $Appcmd set site /site.name:$SiteName "-[path='/'].physicalPath:$SitePath" | Out-Null
  }
  & $Appcmd set app "/app.name:$SiteName/" "/applicationPool:$AppPool" | Out-Null

  $bindings = & $Appcmd list site /name:$SiteName /text:bindings
  if ($bindings -notmatch [regex]::Escape("*:80:$HostHeader")) {
    Write-Log "Adding host binding *:80:$HostHeader"
    & $Appcmd set site "/site.name:$SiteName" "/+bindings.[protocol='http',bindingInformation='*:80:$HostHeader']" | Out-Null
  }

  # Also bind localhost for smoke tests without DNS
  if ($bindings -notmatch "http/\*:80:") {
    # keep default empty-host binding if present
  }

  & $Appcmd start site /site.name:$SiteName | Out-Null

  Write-Log "Listing sites:"
  & $Appcmd list site | ForEach-Object { Write-Log $_ }

  Write-Log "IIS site started. Ensure Node is on 127.0.0.1:3030."
  Write-Log "DONE"
  "IIS_DEPLOY_OK" | Out-File -FilePath (Join-Path $SitePath "DEPLOY_OK.txt") -Encoding ascii
}
catch {
  Write-Log "ERROR: $($_.Exception.Message)"
  exit 1
}
