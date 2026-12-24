# P0-07 — Durable storage

## Backends
| `STORAGE_BACKEND` | Behavior |
|---|---|
| `json` (default) | `data/runtime/sessions.json` + `audit.jsonl` |
| `postgres` | `chat_sessions` + `audit_events` tables; audit still mirrored to JSONL |

## Setup
```bash
# provision DB, then:
set DATABASE_URL=postgres://...
set STORAGE_BACKEND=postgres
npm run db:migrate
```

Schema: `db/schema.sql` · ADR: `docs/ADR-04-POSTGRES.md`

## Phase 2 (next sprint)
`knowledge_chunks` table scaffold is in `db/schema.sql` for pgvector cutover.
RAG **share/hierarchy ACL** is enforced in-process today — see `docs/PHASE2-VECTOR-RAG.md`.
Vector ANN (`VECTOR_BACKEND=pgvector`) is **not** production-ready until that doc’s checklist is done.
