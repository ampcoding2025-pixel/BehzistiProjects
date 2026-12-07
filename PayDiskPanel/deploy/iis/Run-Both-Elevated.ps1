#Requires -RunAsAdministrator
$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
& "$here\Install-IisSite.ps1"
if ($LASTEXITCODE -ne 0 -and $null -ne $LASTEXITCODE) { throw "IIS install failed" }
& "$here\Install-NodeService.ps1"
