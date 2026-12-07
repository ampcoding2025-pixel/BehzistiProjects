# Phase 2 — Vector DB + RAG-share enforcement

**Status:** RAG-share ACL = **done in code** · Vector DB / pgvector = **next sprint** (not “done in the PDF”)

## Done this slice — RAG-share enforcement

Chat / orchestrator / `knowledge_lookup` no longer merge **all** published uploads into the retrieval corpus.

| Caller | Uploads in RAG |
|---|---|
| Authenticated user | Owner + share targets (user / team / role / department / org_node + hierarchy) |
| System-admin / auth bypass | All uploads |
| Anonymous / no principal | **None** (static FAQ / circular / law / Didban still apply under category ACL) |

Entry points:
- `resolveUploadVisibility()` → `src/lib/upload-visibility.ts`
- `loadUploadedDocsForRag()` → `src/lib/knowledge-uploads.ts`
- `retrieve({ uploadVisibility })` → `src/lib/rag.ts`
- Wired from `POST /api/chat`

File-list ACL (`listUploadsVisibleTo`) and RAG ACL now share the same principal rules.

## Next sprint — Vector DB (pgvector)

JSON runtime + in-process lexical/hybrid embeddings remain the pilot store. Production target:

1. Enable `CREATE EXTENSION IF NOT EXISTS vector;`
2. Persist chunk rows (text + embedding + ACL denorm) — see `db/schema.sql` → `knowledge_chunks`
3. Index with `ivfflat` / `hnsw` on `embedding`
4. At retrieve time: **filter by ACL first** (or push-down `owner_id` / share keys), then ANN
5. Keep hybrid RRF (lexical + semantic) as the default mode (`RAG_MODE=hybrid`)

### Env (planned)

| Var | Purpose |
|---|---|
| `VECTOR_BACKEND=json\|pgvector` | Switch (default json until cutover) |
| `EMBEDDING_PROVIDER` | Existing — must match column dims |
| `DATABASE_URL` | Same Postgres as P0-07 |

### Non-goals this sprint

- Full reindex pipeline / migration of historical uploads
- Cross-tenant ANN without ACL predicates
- Claiming “Vector DB done” in assessment PDFs before `VECTOR_BACKEND=pgvector` is live and tested
