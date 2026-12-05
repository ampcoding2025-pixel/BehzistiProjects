# BehzistiSupportBot — Completion Task List

**Basis:** Architecture assessment (Composer audit) + Behzisti RFP v5.0 + DRAFT Requirements  
**Rule:** Finish **P0** before expanding agentic features. Do not treat multi-agent autonomy as a completion milestone.

**Status key:** `[ ]` todo · `[~]` in progress · `[x]` done

---

## P0 — Safety & trust foundation (blockers)

These must be done before real users or organizational data.

| ID | Task | Why | Done when |
|---|---|---|---|
| P0-01 | **Resolve product scope (ADR-01)** — internal manager assistant vs public support widget vs separate products | Architecture, identity, and acceptance depend on this | Written decision approved by business owner |
| P0-02 | **Approve hosting + LLM provider / data residency (ADR-03)** | Prevents unauthorized cloud processing of org/PII data | Signed provider + environment decision |
| P0-03 | **Implement SSO + mandatory 2FA** | RFP / DRAFT identity requirement | Users authenticate via org IdP; 2FA enforced |
| P0-04 | **Enforce AuthZ on every API** (chat, handoff, routing, knowledge, settings, traces) | Roles exist but APIs accept client-supplied IDs; CORS `*` | Negative tests: zero unauthorized queue/history/knowledge access |
| P0-05 | **Lock CORS to approved origins** | Widget-friendly `*` is unsafe for protected data | Allowlist only; documented origins |
| P0-06 | **Privacy / PII review** for sessions, traces, Didban excerpts, provider payloads | Names may remain in historical answers; traces store questions | **Done (interim):** redaction + trace fingerprints; Didban already redacts; full DLP still open |
| P0-07 | **Replace local JSON with durable DB** (sessions, users, audit events) | `sessions.json` / traces are not enterprise storage | **Partial:** atomic JSON writes; PostgreSQL still ADR-04 / production target |
| P0-08 | **Independent audit trail** (tamper-resistant; SIEM-ready) | Local capped traces ≠ RFP audit | **Done (interim):** `audit.jsonl` + `/api/audit`; SIEM forward still open |
| P0-09 | **Backup + recovery evidence** | RFP RPO ≤24h / RTO ≤4h | **Done (interim):** `npm run backup` → `data/backups/`; schedule + restore drill still needed |
| P0-10 | **Write autonomy / safety boundary** | Model must not decide eligibility or mutate cases | Documented allow / deny / human-approval actions |

**P0 exit:** Controlled pilot boundary approved (identity, privacy, storage, audit, backup).

---

## P1 — Trustworthy assistant core (RFP Q&A readiness)

| ID | Task | Why | Done when |
|---|---|---|---|
| P1-01 | **Knowledge lifecycle** — upload → review → approve → publish → version → deactivate | RFP authoritative knowledge | **Partial:** published-only retrieve + `POST /api/knowledge/lifecycle`; full upload/review UI still open |
| P1-02 | **Revocation ≤ 5 minutes** | RFP pp. 9–10 | **Partial:** overrides + `KNOWLEDGE_CACHE_TTL_MS` (default 60s); SLA drill still needed |
| P1-03 | **Source metadata schema** (owner, number, issuer, version, dates, validity, page/section) | Citations incomplete today | **Done (schema):** `KnowledgeGovernance` on docs; page/section still optional |
| P1-04 | **Permission-aware retrieval** (category / workspace / service ACL before model context) | App-ID ≠ user authorization | **Partial:** `appId` + `categoryIds` filters; user-bound ACL still open |
| P1-05 | **Hybrid RAG** — keep lexical baseline; add Persian-capable embeddings + rerank | Lexical-only recall gaps | **Done (interim):** hybrid RRF + local n-gram embeds; optional Ollama embeds; `RAG_MODE` / `EMBEDDING_PROVIDER` |
| P1-06 | **Structured citations + claim verification** | Model source numbers not validated | **Partial:** structured `sources[]` on answers; claim-level verification still open |
| P1-07 | **Abstention / conflict / stale handling** | RFP grounded answers | **Done (interim):** empty/weak match (`rawConfidence < 0.45`) → abstain + handoff; conflict merge still open |
| P1-08 | **Calibrate confidence vs match score** | Lexical score ≠ correctness | **Partial:** raw match vs historical validity cap; answer-quality model still open |
| P1-09 | **Persian golden-set evaluation gate** | No release gate today | **Done:** `data/eval/golden-set.json` + `POST /api/eval/rag` / `npm run eval:rag` (8/8) |
| P1-10 | **Secure human handoff** (AuthZ + ownership + after-hours policy) | Queue works; access control unverified | **Done (interim):** SSO↔agent email bind, permission + ownership checks, after-hours gate; see `docs/P1-HANDOFF-AUTHZ.md` |
| P1-11 | **Provider comparison on golden set** | Multiple providers exist; none approved for production | **Done (interim):** `POST /api/eval/providers` + `npm run eval:providers` → `data/eval/chosen-provider.json` |
| P1-12 | **Didban policy** — unvalidated historical answers vs cloud models (ADR-12) | Privacy + quality | **Done (interim):** `docs/ADR-12-DIDBAN.md` + validity down-rank/label; per-provider allow matrix still ops |

**P1 exit:** Source-grounded organizational Q&A passes citation, abstention, and AuthZ gates.

---

## P2 — Controlled agentic operations

| ID | Task | Why | Done when |
|---|---|---|---|
| P2-01 | **Bounded orchestrator** (deterministic workflow: retrieve → verify → answer/abstain/handoff) | Book Ch. 2/5/7; avoid free-form autonomy | Explicit task state machine tested |
| P2-02 | **Tool risk/contract register** | Before any model-callable tool | Purpose, schema, ACL, timeout, audit, approval defined |
| P2-03 | **Tool execution gateway** (allowlist, validate args, rate limit, log) | RFP + DRAFT exclusions | No direct DB/shell/internet from model |
| P2-04 | **One read-only knowledge lookup tool** (if needed) | Safe first agentic step | Tests for invalid input, timeout, injection |
| P2-05 | **Approved statistics API catalog** (read-only) | RFP management analytics | Typed tools only; failure isolated from chat |
| P2-06 | **Deterministic calculation engine** (sum/%/rate with formula provenance) | RFP; do not let LLM invent math | Traceable inputs/outputs |
| P2-07 | **Evidence verification + reflection step** | Book Ch. 4/8 | Unsupported claims blocked before user sees them |
| P2-08 | **Human-reviewed feedback loop** (labels → golden cases → prompt/knowledge changes) | Continuous improvement without auto-publish | Approver + rollback required |
| P2-09 | **Conversation retention** (12 months searchable per policy) | RFP p. 12 | Retention/deletion/legal-hold jobs |

**P2 exit:** Bounded agentic assistant with policy-gated tools and measurable quality loop.

---

## P3 — Management capabilities & production polish

| ID | Task | Why | Done when |
|---|---|---|---|
| P3-01 | **Document templates + drafting** (minutes, letters, reports, …) | RFP drafting | Templates editable; sources + AI label |
| P3-02 | **Named human approval before official use/distribution** | RFP; DRAFT no auto-publish | No silent publication |
| P3-03 | **Export DOCX/PDF/Excel** with Persian RTL | RFP | Format acceptance tests pass |
| P3-04 | **Reports / dashboards** (weekly/monthly and approved schedules) | RFP analytics | Only authorized data; chart↔table consistency |
| P3-05 | **Jalali dates, notifications, global search** | RFP UX | Accepted by business/UX |
| P3-06 | **PDF/Word/OCR (+ speech if approved)** ingestion | RFP input processing | Extraction status + human correction |
| P3-07 | **Proactive findings** (stale evidence, conflicts, open actions) | RFP 2-12 | Suggestions only; no auto-change |
| P3-08 | **Ops monitoring, alerting, runbooks** | RFP continuity | On-call can detect/recover provider/source failures |
| P3-09 | **Load & SLA evidence** (≤10s meaningful, ≤30s final, 99.5%) | RFP NFR | Test report attached to acceptance pack |
| P3-10 | **Training, handover, data export / exit support** | RFP commercial deliverables | Signed acceptance package |
| P3-11 | **AI specialized workers (CWD)** — only if measured need | Book Ch. 6 | Single reconciled user-facing answer; budgets + escalation |
| P3-12 | **Multimodal / advanced autonomy** | Book Ch. 11 | Deferred unless evidenced user need + governance |

**P3 exit:** RFP acceptance evidence pack (pilot + security + recovery + training).

---

## Suggested execution order (next 8 work packages)

1. **WP1 — Scope & ADRs** — P0-01, P0-02, P0-10, ADR register freeze  
2. **WP2 — Identity & API hard boundary** — P0-03, P0-04, P0-05  
3. **WP3 — Privacy & persistence** — P0-06, P0-07, P0-08, P0-09  
4. **WP4 — Knowledge governance** — P1-01 … P1-04, P1-12  
5. **WP5 — Answer quality** — P1-05 … P1-09, P1-11  
6. **WP6 — Secure handoff** — P1-10  
7. **WP7 — Bounded tools** — P2-01 … P2-07  
8. **WP8 — Management + acceptance** — P2-08/09, then P3-* as scoped  

---

## Open decisions that block “done”

| ADR | Question |
|---|---|
| ADR-01 | Internal assistant, public bot, or both (separated)? |
| ADR-02 | Which SSO/IdP? |
| ADR-03 | Which LLM may see confidential data? |
| ADR-04 | PostgreSQL + pgvector OK? |
| ADR-05 | Phase 1 authoritative document categories? |
| ADR-06 | Approved org APIs/tools? |
| ADR-07 | Which management workflows are Phase 1? |
| ADR-08 | Which outputs need named human approval? |
| ADR-09 | Final concurrency/SLA (resolve DRAFT 5s vs RFP 10s)? |
| ADR-10 | Existing backup/SIEM to integrate? |
| ADR-11 | If RFP and DRAFT conflict, which is contractual? |
| ADR-12 | May Didban historical answers go to cloud models? |

---

## Explicitly out of “complete MVP” unless approved

- Unrestricted multi-agent swarms  
- Model write-access to cases/databases  
- Internet search / arbitrary code execution  
- Auto-publishing model output  
- Auto fine-tuning on organizational data  
- Cross-chat long-term memory (DRAFT Phase 1 exclusion)

---

*Derived from `BehzistiSupportBot_Agentic_AI_Architecture_Assessment_EN_Composer_Audit.html`. Update checkboxes as work lands.*
