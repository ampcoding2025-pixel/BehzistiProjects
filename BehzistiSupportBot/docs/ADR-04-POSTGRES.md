# ADR-04 — Durable storage (P0-07)

**Status:** Accepted for pilot  
**Date:** 2026-12-05

## Decision
1. Introduce a storage backend switch: `STORAGE_BACKEND=json|postgres` (default **json** for local/dev).
2. Production target is **PostgreSQL** via `DATABASE_URL`.
3. Schema covers `chat_sessions`, `audit_events` (extensible to auth sessions later).
4. Migrate with `npm run db:migrate`. JSON remains supported until cutover.

## Consequences
Ops must provision Postgres before disabling JSON. Backup script still covers `data/runtime/` for JSON; DB backups use standard `pg_dump`.
