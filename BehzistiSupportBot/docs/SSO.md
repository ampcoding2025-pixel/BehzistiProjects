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

## Environment variables (production / public host)

App process may listen on `10.0.28.31:3030`, but **SSO redirect_uri must be the public HTTPS hostname**.

```env
APP_PUBLIC_ORIGIN=https://chat.behzisti.ir
SSO_BASE_URL=https://my.behzisti.gov.ir/sso-api
SSO_CLIENT_ID=3035031206
SSO_CLIENT_SECRET=***
SSO_REDIRECT_URI=https://chat.behzisti.ir/VerifySSO
SSO_POST_LOGIN_PATH=/knowledge
SSO_SESSION_SECRET=long-random-string
SSO_SCOPE=openid profile
SSO_MOCK=false
SSO_MOCK_AUTO=false
COOKIE_SECURE=true
CORS_ALLOWED_ORIGINS=https://chat.behzisti.ir,http://10.0.28.31:3030
AUTH_REQUIRED=true
```

`SSO_BASE_URL` must include `/sso-api` (org BaseURL). The app appends `/connect/authorize`, `/connect/token`, `/account/userinfo`.

### Links registered with the SSO team

1. **`redirect_uri` (VerifySSO):** `https://chat.behzisti.ir/VerifySSO`
2. **Login entry (LoginSSO):** `https://chat.behzisti.ir/LoginSSO`

Do **not** register `http://10.0.28.31:3030/VerifySSO` as the primary redirect_uri unless the IdP also allows it — browsers hit the public domain.

### Reverse proxy checklist

- TLS terminates at `https://chat.behzisti.ir` → proxy to `http://10.0.28.31:3030`
- Forward `X-Forwarded-Proto: https` and `X-Forwarded-Host: chat.behzisti.ir`
- `/LoginSSO` and `/VerifySSO` stay publicly reachable (no auth middleware in front)

### Still needed from you

- Paste **SSO_CLIENT_ID** and **SSO_CLIENT_SECRET** (or set them on the server `.env` / `.env.local`)
- Confirm IdP 2FA is on for production users
- Confirm authorize path `/connect/authorize` on `https://my.behzisti.gov.ir`

## Implemented routes

- `GET /LoginSSO` — start SSO (public)
- `GET /VerifySSO` — callback
- `GET /login` — branded gate (**دستیار هوش مدیریتی**); only **ورود** → IdP
- App pages require a signed SSO session (`middleware.ts`); anonymous users are redirected to `/login`
- `GET /api/auth/me` — current user + config status
- `GET|POST /api/auth/logout` — clears app session, redirects browser to **`/login`**
  - IdP logout runs in a hidden iframe on `/login?sso_logout=1` (IdP does not honor `returnUrl`)
  - Pass `?federated=0` to skip the IdP iframe hint
  - Login CTA opens `/LoginSSO` in a **popup** (and `?prompt=login` only after logout) so this tab can finish login into the app
  - On the IdP page (`/dargah/user/sign-in`) users may pick national-ID login or «ورود از طریق درگاه دولت من». Normal SSO returns to `VerifySSO` → app. If دولت من abandons OAuth and lands on `dargah/systems`, the login tab detects return/focus/popup-close (or «ورود به سامانه») and calls `/LoginSSO` without prompt to reuse the IdP session → `VerifySSO` → app (same end state as local password login). Escape hatch: `/dolatman-resume` → `/LoginSSO`.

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
3. Restart — `/LoginSSO` goes to `https://my.behzisti.gov.ir/sso-api/connect/authorize`

## Local test

Visit `/login` → **ورود آزمایشی (Mock SSO)**.
