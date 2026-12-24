# P0-04 / P0-05 — AuthZ + CORS

## AuthZ
Operator APIs require signed SSO cookie (`requireAuth`) when `AUTH_REQUIRED=true` (default).

Protected (401 without session): handoff (non-request), routing, knowledge, lifecycle, ACL, audit, agent-trace, tools, stats, calc, feedback, eval (unless `EVAL_OPEN=true`), **AI providers**, **Ollama status**, **database-connections**.

Chat session read/continue: requires session `accessKey` (header/query/body) **or** authenticated operator with `viewQueue`. Bare `sessionId` alone is rejected (Phase 1 IDOR fix).

Public: chat widget POST (new session mints `accessKey`), handoff `action=request`, LoginSSO/VerifySSO/MockSSO.

## CORS
`Access-Control-Allow-Origin` is never `*`. Only `CORS_ALLOWED_ORIGINS` + `APP_PUBLIC_ORIGIN` + localhost defaults.

## Negative tests
```bash
npm run test:authz
```
Expect all protected routes → **401**, evil Origin → no matching ACAO.
