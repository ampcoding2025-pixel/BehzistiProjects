# P0 — Privacy, persistence, audit, backup

## PII minimization
- Traces store a **fingerprint** of the question by default (not full text). Set `TRACE_STORE_FULL_QUESTION=true` only if needed (still PII-redacted).
- Session messages redact national ID / phone / email / card-like patterns (`SESSION_REDACT_PII=true` by default).
- Didban sync already redacts national ID / phone / email in excerpts.

## Atomic persistence
JSON runtime files are written via temp+rename (`src/lib/persist/atomic.ts`):
- `sessions.json`
- `agent-traces.json`
- `auth-sessions.json`

This reduces corruption risk vs direct overwrite. **PostgreSQL remains the production target** (ADR-04); this is the interim durable-local step.

## Independent audit trail
Append-only `data/runtime/audit.jsonl` (not the capped agent-trace list).

Events include: `auth.login`, `auth.logout`, `handoff.claim|assign|reply|close`.

Read (auth required): `GET /api/audit?limit=100`

## Backup
```bash
npm run backup
```
Copies `data/runtime/*` → `data/backups/runtime-YYYYMMDD-HHMMSS/` with `MANIFEST.json`.

Schedule daily (Windows Task Scheduler / cron) for RPO ≤24h evidence. Restore: stop app, copy files back into `data/runtime`.

## Env knobs
```env
SESSION_REDACT_PII=true
TRACE_STORE_FULL_QUESTION=false
TRACE_MAX_RETAIN=80
```
