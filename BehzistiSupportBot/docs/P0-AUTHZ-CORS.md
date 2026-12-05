# P0-04 / P0-05 — AuthZ + CORS

## AuthZ
Operator APIs require signed SSO cookie (`requireAuth`) when `AUTH_REQUIRED=true` (default).

Protected (401 without session): handoff (non-request), routing, knowledge, lifecycle, ACL, audit, agent-trace, tools, eval (unless `EVAL_OPEN=true`).

Public: chat widget, handoff `action=request`, LoginSSO/VerifySSO/MockSSO.

## CORS
`Access-Control-Allow-Origin` is never `*`. Only `CORS_ALLOWED_ORIGINS` + `APP_PUBLIC_ORIGIN` + localhost defaults.

## Negative tests
```bash
npm run test:authz
```
Expect all protected routes → **401**, evil Origin → no matching ACAO.
