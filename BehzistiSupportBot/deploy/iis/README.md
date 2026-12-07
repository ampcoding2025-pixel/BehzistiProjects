# IIS deploy — chat.behzisti.ir

Next.js keeps running on **Node (`127.0.0.1:3030`)**. IIS terminates HTTP and reverse-proxies to Node via ARR + URL Rewrite.

## One-time install (elevated PowerShell)

```powershell
cd C:\Users\m.alipor\BehzistiProjects\BehzistiSupportBot\deploy\iis
powershell -ExecutionPolicy Bypass -File .\Install-IisSite.ps1
```

## App process (Windows service)

Do **not** rely on a terminal `npm run start`. Use the NSSM service:

```powershell
# one-time (elevated)
powershell -ExecutionPolicy Bypass -File .\Install-NodeService.ps1
```

- Service name: `BehzistiSupportBot`
- Auto-start on boot; restarts if the process exits
- Logs: `C:\inetpub\chat.behzisti.ir\logs\`

```powershell
nssm status BehzistiSupportBot          # C:\Tools\nssm\nssm.exe
nssm restart BehzistiSupportBot
# after code deploy:
cd C:\Users\m.alipor\BehzistiProjects\BehzistiSupportBot
npm run build
nssm restart BehzistiSupportBot
```

## Required proxy headers

`web.config` sets:

- `X-Forwarded-Proto: https`
- `X-Forwarded-Host: chat.behzisti.ir`

## Notes

- Bind host header `chat.behzisti.ir` on port **80**. Put TLS on an edge device or add an HTTPS binding with a cert in IIS later.
- Physical path: `C:\inetpub\chat.behzisti.ir` (only hosts `web.config`).
