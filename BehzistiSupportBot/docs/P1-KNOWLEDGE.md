# P1 — Knowledge lifecycle, citations, evaluation

## Lifecycle
Each `KnowledgeDoc` has `governance.status`:
`draft → in_review → approved → published → deprecated|revoked`

- **Answers retrieve only `published`** (+ currently effective dates).
- Didban historical answers are `published` but `validity=available_unvalidated` (down-ranked, low confidence).
- Runtime overrides: `POST /api/knowledge/lifecycle` `{ docId, status }`  
  File: `data/runtime/knowledge-lifecycle.json`  
  Propagation: cache TTL (`KNOWLEDGE_CACHE_TTL_MS`, default 60s) — set lower for ≤5 minute revocation SLA.

## Citations
Chat responses include structured `sources[]`:
id, title, source, score, documentNumber, issuer, version, date, status, validity, excerpt.

## Abstention
`buildAnswer` abstains (confidence=0, empty citations, handoff suggested) when:
- no published chunks match, or
- raw lexical confidence `< 0.45` (filters weak / off-topic hits).

## Category ACL
`retrieve(query, { appId, categoryIds })` filters by app scope and optional category allowlist.

## Hybrid RAG (P1-05)
Default `RAG_MODE=hybrid`:
1. Lexical token match (baseline)
2. Persian-friendly local hashed n-gram embeddings (`EMBEDDING_PROVIDER=local`)
3. Optional `EMBEDDING_PROVIDER=ollama` + `OLLAMA_EMBED_MODEL`
4. Reciprocal-rank fusion + light title re-rank

Set `RAG_MODE=lexical` to disable semantic channel.

## Golden-set eval
- Cases: `data/eval/golden-set.json`
- API: `POST /api/eval/rag` (open when `EVAL_OPEN=true`)
- CLI: `npm run eval:rag` (app must be running)

Pass gate default: `EVAL_MIN_PASS_RATE=0.75`
