# Production env on 10.0.28.31 → https://chat.behzisti.ir

Tracked files (pull these):

- `BehzistiSupportBot/.env.local`
- `BehzistiSupportBot/.env.example`

Required values already in repo:

```env
APP_PUBLIC_ORIGIN=https://chat.behzisti.ir
SSO_REDIRECT_URI=https://chat.behzisti.ir/VerifySSO
SSO_BASE_URL=https://my.behzisti.gov.ir
SSO_MOCK=false
SSO_MOCK_AUTO=false
COOKIE_SECURE=true
AUTH_REQUIRED=true
CORS_ALLOWED_ORIGINS=https://chat.behzisti.ir,http://10.0.28.31:3030
```

Fill only on the server (or paste into chat for us to write):

```env
SSO_CLIENT_ID=
SSO_CLIENT_SECRET=
SSO_SESSION_SECRET=<strong random>
```

After pull on `10.0.28.31`:

```bash
cd BehzistiSupportBot
npm install
npm run build
npm run start
# or: npm run dev
```

Proxy must send `X-Forwarded-Proto: https` and `X-Forwarded-Host: chat.behzisti.ir`.
