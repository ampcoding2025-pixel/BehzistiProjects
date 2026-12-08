# P1 / Phase 2 — Knowledge lifecycle, file ingest, citations, evaluation

## File ingest (Phase 2)
`POST /api/knowledge/upload` accepts JSON text **or** `multipart/form-data` with `file`:
- `.txt` / `.docx` / `.pdf` (text layer via pdf-parse)
- `.png` / `.jpg` → Persian+English OCR (tesseract.js)
- Scanned PDFs with almost no text → `extractionStatus=needs_ocr` (edit text in Governance before publish)

Originals: `data/runtime/knowledge-files/`

## Lifecycle
Each `KnowledgeDoc` has `governance.status`:
`draft → in_review → approved → published → deprecated|revoked`

- **Answers retrieve only `published`** (+ currently effective dates).
- **Publish requires** non-empty `categoryIds` and extracted/manual text.
- Publish appends an immutable row to `versionHistory`.
- Didban historical answers are `published` but `validity=available_unvalidated` (down-ranked, low confidence).
- Runtime overrides: `POST /api/knowledge/lifecycle` `{ docId, status }`  
  File: `data/runtime/knowledge-lifecycle.json`  
  Propagation: cache TTL (`KNOWLEDGE_CACHE_TTL_MS`, default 60s) — set lower for ≤5 minute revocation SLA.

## Citations
Chat responses include structured `sources[]`:
id, title, source, score, documentNumber, issuer, version, date, status, validity, excerpt.
After claim verification, only **grounded** citation IDs are returned (aligned with orchestrator).

## Abstention
`buildAnswer` abstains (confidence=0, empty citations, handoff suggested) when:
- no published chunks match, or
- raw lexical confidence `< 0.45` (filters weak / off-topic hits).

## Category ACL
`retrieve(query, { appId, categoryIds })` filters by app scope and optional category allowlist.
Phase 2 default: `ACL_OPEN_BY_DEFAULT=false` (deny when no user/app mapping).
`undefined` allowlist = unrestricted; `[]` = deny-all; uncategorized docs are hidden under an allowlist.

## Hybrid RAG (P1-05)
Default `RAG_MODE=hybrid`:
1. ACL-filter corpus (upload shares + category + published-only)
2. Traditional chunking of uploads (`RAG_CHUNK_CHARS`, overlap) — see `src/lib/text-chunking.ts`
3. Lexical token match on each chunk (baseline)
4. Persian-friendly local hashed n-gram embeddings (`EMBEDDING_PROVIDER=local`)
5. Optional `EMBEDDING_PROVIDER=ollama` + `OLLAMA_EMBED_MODEL`
6. Reciprocal-rank fusion + light title re-rank → top-k `chunkText` passages

Set `RAG_MODE=lexical` to disable semantic channel.
Set `RAG_CHUNK_UPLOADS_ONLY=false` to chunk long static circulars/laws as well.

## Golden-set eval
- Cases: `data/eval/golden-set.json`
- API: `POST /api/eval/rag` (open when `EVAL_OPEN=true`)
- CLI: `npm run eval:rag` (app must be running)

Pass gate default: `EVAL_MIN_PASS_RATE=0.75`
