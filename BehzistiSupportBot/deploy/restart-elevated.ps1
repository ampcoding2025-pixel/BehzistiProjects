$ErrorActionPreference = "Continue"
Start-Process -FilePath "C:\Tools\nssm\nssm.exe" -ArgumentList "restart","BehzistiSupportBot" -Verb RunAs -Wait
Start-Sleep -Seconds 6
$status = & "C:\Tools\nssm\nssm.exe" status BehzistiSupportBot
if ($status -match "STOPPED") {
  Start-Process -FilePath "C:\Tools\nssm\nssm.exe" -ArgumentList "start","BehzistiSupportBot" -Verb RunAs -Wait
  Start-Sleep -Seconds 8
}
& "C:\Tools\nssm\nssm.exe" status BehzistiSupportBot
try {
  $r = Invoke-WebRequest -Uri "http://127.0.0.1:3030/api/me" -UseBasicParsing -TimeoutSec 20
  Write-Output ("api_me=" + [int]$r.StatusCode)
} catch {
  if ($_.Exception.Response) {
    Write-Output ("api_me=" + [int]$_.Exception.Response.StatusCode)
  } else {
    Write-Output ("api_me_err=" + $_.Exception.Message)
  }
}
