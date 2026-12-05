# Organizational SSO integration

Based on `RFP/SSOConnectionHelp.pdf` (authorization code + Basic client credentials).

## Important: the two URLs are NOT interchangeable

| URL | Role | Example |
|---|---|---|
| **`/VerifySSO`** | `redirect_uri` callback — receives `?code=&state=` | `https://YOUR-DOMAIN/VerifySSO` |
| **`/LoginSSO`** | Public login starter — redirects browser to SSO `/connect/authorize` | `https://YOUR-DOMAIN/LoginSSO` |

**Do not swap them.**

1. Introduce **`redirect_uri`** (`/VerifySSO`) to the SSO team first.
2. They create **ClientId** + **ClientSecret** for that callback.
3. Introduce **`/LoginSSO`** as the login entry that replaces the old SSO login link.
4. `/LoginSSO` must stay **public** (no local-session middleware).
5. In the authorize request, `redirect_uri` must equal the registered VerifySSO URL.

## Flow

```
User → GET /LoginSSO
     → 302 https://{SsoBaseUrl}/connect/authorize
         ?response_type=code
         &scope=openid profile
         &client_id=...
         &state=...
         &redirect_uri=https://YOUR-DOMAIN/VerifySSO
     → User authenticates at SSO
     → 302 https://YOUR-DOMAIN/VerifySSO?code=...&state=...
     → POST /connect/token (Basic auth)
     → GET /account/userinfo
     → Set local auth cookie → redirect into the app
```

## Environment variables (current staging values)

```env
APP_PUBLIC_ORIGIN=http://10.0.4.180:3030
SSO_BASE_URL=https://my.behzisti.gov.ir
SSO_CLIENT_ID=
SSO_CLIENT_SECRET=
SSO_REDIRECT_URI=http://10.0.4.180:3030/VerifySSO
SSO_POST_LOGIN_PATH=/
SSO_SESSION_SECRET=long-random-string
SSO_SCOPE=openid profile
```

### Links to introduce to the SSO team (staging)

1. **`redirect_uri` (VerifySSO):** `http://10.0.4.180:3030/VerifySSO`
2. **Login entry (LoginSSO):** `http://10.0.4.180:3030/LoginSSO`

`:3030` is included because this Next.js app listens on port 3030. If you put a reverse proxy on `http://10.0.4.180/` (port 80), register **without** `:3030` and update `APP_PUBLIC_ORIGIN` + `SSO_REDIRECT_URI` to match.

### Still missing

- **SSO_CLIENT_ID** and **SSO_CLIENT_SECRET** (issued after redirect_uri registration)
- Confirm whether **2FA** is entirely handled inside SSO (expected: yes)
- Confirm post-login landing path (default `/`)
- Confirm SSO authorize path is exactly `/connect/authorize` on `https://my.behzisti.gov.ir`

## Implemented routes

- `GET /LoginSSO` — start SSO (public)
- `GET /VerifySSO` — callback
- `GET /login` — UI with SSO button + registration link hints
- `GET /api/auth/me` — current user + config status
- `GET|POST /api/auth/logout` — local logout; `?federated=1` also hits SSO logout

## Mock mode (until ClientId/Secret arrive)

```env
SSO_MOCK=true
SSO_MOCK_AUTO=true
```

Flow:

1. `/LoginSSO` → `/MockSSO` (pick mock user)
2. Continue → `/VerifySSO?code=mock_code_manager&state=...`
3. Local auth cookie set → app

**Swap to real SSO later:**

1. Put `SSO_CLIENT_ID` + `SSO_CLIENT_SECRET` in `.env.local`
2. Set `SSO_MOCK=false` (and ideally `SSO_MOCK_AUTO=false`)
3. Restart — `/LoginSSO` goes to `https://my.behzisti.gov.ir/connect/authorize`

## Local test

Visit `/login` → **ورود آزمایشی (Mock SSO)**.
