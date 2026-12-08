# Phase 2 — Vector DB + RAG-share enforcement

**Status:** RAG-share ACL = **done** · Traditional chunked RAG = **done (in-process)** · Vector DB / pgvector = **next sprint**

## Test switch — bypass upload ACL on RAG

`RAG_ENFORCE_UPLOAD_ACL=false` (current default for pilot testing) loads **all** uploads into RAG and skips category ACL on retrieve. Set to `true` before production demos that must prove share isolation. Trace shows `uploadAcl: acl-bypassed-test`.

## Done this slice — RAG-share enforcement

When `RAG_ENFORCE_UPLOAD_ACL=true`, chat / orchestrator / `knowledge_lookup` no longer merge **all** published uploads into the retrieval corpus.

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

## Done this slice — traditional chunked RAG

Retrieve path is now:

1. **ACL filter** (upload visibility + category + published-only)
2. **Chunk** published upload text (`src/lib/text-chunking.ts`) — paragraph/sentence pack with overlap
3. **Score** lexical / hybrid RRF on each chunk (not the whole file)
4. Return top-k passages (`RetrievedChunk.chunkText`) for answer + LLM context

Env (optional):

| Var | Default | Purpose |
|---|---|---|
| `RAG_CHUNK_CHARS` | `900` | Soft max characters per chunk |
| `RAG_CHUNK_OVERLAP` | `120` | Overlap into next chunk |
| `RAG_CHUNK_UPLOADS_ONLY` | `true` | Chunk uploads always; keep short static FAQ/circular whole |

No durable vector index yet — embeddings stay in-process (local n-gram / Ollama).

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
