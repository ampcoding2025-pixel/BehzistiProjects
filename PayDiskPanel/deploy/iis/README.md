# IIS + Windows service — PayDiskPanel

Same pattern as BehzistiSupportBot:

1. **Node** runs as Windows service `PayDiskPanel` on **:3020** (auto-start, restart on crash)
2. **IIS** reverse-proxies to that process

## One-time (elevated PowerShell)

```powershell
cd C:\Users\m.alipor\BehzistiProjects\PayDiskPanel
npm install
npm run build

cd deploy\iis
powershell -ExecutionPolicy Bypass -File .\Install-IisSite.ps1
powershell -ExecutionPolicy Bypass -File .\Install-NodeService.ps1
```

## Access

| URL | Notes |
| --- | --- |
| `http://10.0.28.31:8089/` | IIS smoke binding (no host header) |
| `http://paydisk.behzisti.ir/` | Host header on port 80 (add DNS/hosts if needed) |
| `http://10.0.28.31:3020/` | Direct Node (bypass IIS) |

## After code updates

```powershell
cd C:\Users\m.alipor\BehzistiProjects\PayDiskPanel
npm run build
C:\Tools\nssm\nssm.exe restart PayDiskPanel
```

## Lab SQL (Windows auth)

If lab DB calls fail under the service, open **services.msc** → **PayDiskPanel** → Log On → your domain user (Trusted_Connection).

Logs: `C:\inetpub\paydisk.behzisti.ir\logs\`
