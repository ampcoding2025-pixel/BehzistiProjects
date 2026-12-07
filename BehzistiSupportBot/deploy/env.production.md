# Production env on 10.0.28.31 → https://chat.behzisti.ir

Tracked files (pull these):

- `BehzistiSupportBot/.env.local`
- `BehzistiSupportBot/.env.example`

Values already in `.env.local` / `.env.example` (pull on `10.0.28.31`):

```env
APP_PUBLIC_ORIGIN=https://chat.behzisti.ir
SSO_REDIRECT_URI=https://chat.behzisti.ir/VerifySSO
SSO_BASE_URL=https://my.behzisti.gov.ir/sso-api
SSO_CLIENT_ID=3035031206
SSO_CLIENT_SECRET=***
SSO_MOCK=false
SSO_MOCK_AUTO=false
COOKIE_SECURE=true
AUTH_REQUIRED=true
CORS_ALLOWED_ORIGINS=https://chat.behzisti.ir,http://10.0.28.31:3030
ALLOW_CLOUD_LLM=false
# STORAGE_BACKEND=postgres
# DATABASE_URL=postgres://...
```

Resolved IdP endpoints (BaseURL + path):

- Authorize: `https://my.behzisti.gov.ir/sso-api/connect/authorize`
- Token: `https://my.behzisti.gov.ir/sso-api/connect/token`
- UserInfo: `https://my.behzisti.gov.ir/sso-api/account/userinfo`

After pull on `10.0.28.31`:

```bash
cd BehzistiSupportBot
npm install
npm run build
npm run start   # Node backend on 0.0.0.0:3030
```

IIS reverse-proxies `http://chat.behzisti.ir` (and smoke port `8088`) → `127.0.0.1:3030`.

- Site: `chat.behzisti.ir` (physical path `C:\inetpub\chat.behzisti.ir`)
- Installer: `deploy/iis/Install-IisSite-v2.ps1` (elevated)
- `web.config` sets `X-Forwarded-Proto: https` and `X-Forwarded-Host: chat.behzisti.ir`

Smoke test: open `https://chat.behzisti.ir/login` → **ورود** → IdP → `/VerifySSO` → `/api/auth/me`.
