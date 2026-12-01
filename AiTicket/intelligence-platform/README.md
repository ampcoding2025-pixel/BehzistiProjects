# Organizational Intelligence Platform

**Audience:** Senior architects, product owners, HQ analytics stakeholders  
**Location:** `AiTicket/intelligence-platform/` (third app; existing `.NET AiTicket.Api` unchanged)  
**Status:** HQ MVP live — Interactive Analyst + Autonomous Scan v1  

National HQ platform for **detecting KPI deviations**, **investigating with evidence**, **proposing PDCA actions**, and **learning from outcomes** — without fabricating causality or using LLMs as the source of truth.

| Document | Purpose |
| --- | --- |
| **This README** | Stack, requirements, user stories |
| [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) | Architecture for design review |
| [`docs/00-architecture-mvp.md`](./docs/00-architecture-mvp.md) | Confirmed MVP decisions |
| [`docs/01-target-architecture.md`](./docs/01-target-architecture.md) | Target 9-layer hybrid vision |
| [`docs/02-agent-contracts.md`](./docs/02-agent-contracts.md) | Agent roles & approved tools |
| [`docs/03-implementation-roadmap.md`](./docs/03-implementation-roadmap.md) | Staged delivery |
| [`docs/04-analytical-accuracy-diagnosis.md`](./docs/04-analytical-accuracy-diagnosis.md) | Analytical rigor fixes |

---

## 1. Stack

| Layer | Choice | Notes |
| --- | --- | --- |
| Frontend | **Next.js 15 + React + TypeScript** | RTL Persian UI, ECharts, port **3010** |
| Backend | **FastAPI + Python 3.12** | OpenAPI, port **8090/8091** |
| Facts DB | **SQL Server (Didban / DidehbanDb)** | **Read-only** — Cookie, CookieFlow, dimensions |
| App state DB | **SQLite** (swap → PostgreSQL) | Targets, investigations, hypotheses, evidence, PDCA, snapshots, fishbone |
| Semantic layer | **`kpi_registry.json`** | Formulas, units, default targets, dimensions |
| Orchestration | **`ChiefOrchestrator`** (deterministic) | LangGraph later if multi-step debate needed |
| Agents | Typed specialist agents | Approved tools only; no ad-hoc SQL |
| Narrative LLM | Optional OpenAI-compatible gateway | Aggregates only; **never** calculates KPIs; **no PII / case text** |
| Charts | ECharts | Contribution, trends, process delays |
| Auth (now) | Open HQ pilot | Enterprise IdP + RBAC later |
| Deploy model | Local / on-prem friendly | Leaves AiTicket .NET stack untouched |

**Principle:** SQL + Python compute numbers; agents structure evidence; LLM narrates approved aggregates only.

---

## 2. Functional requirements

| ID | Requirement | Priority | Status |
| --- | --- | --- | --- |
| FR-01 | Display HQ executive KPIs for a selected period (current vs prior) | Must | Live |
| FR-02 | Compare KPI actual vs official target (`gapToTarget`, `missesTarget`) | Must | Live |
| FR-03 | Dual delta semantics: relative % and percentage points | Must | Live |
| FR-04 | Interactive investigation for a selected KPI | Must | Live |
| FR-05 | Contribution by region / department / subject | Must | Live |
| FR-06 | Rate-aware contribution for composition KPIs (e.g. N1 voice-noise) | Must | Live |
| FR-07 | Related-KPI discovery for root-cause context (typed relationships) | Should | Live |
| FR-08 | Process delay aggregates from CookieFlow (status / dept / person) | Should | Live |
| FR-09 | Case-level association probe (voice vs non-voice delays) — association only | Should | Live |
| FR-10 | Dynamic Ishikawa fishbone from evidence-backed hypotheses | Should | Live |
| FR-11 | Management report sections **A–J** (facts / hypotheses / unknowns / PDCA) | Must | Live |
| FR-12 | Evidence consistency validator before treating recommendations as evidence-based | Must | Live |
| FR-13 | Epistemic statuses on findings/hypotheses (observation, association, hypothesis, insufficient evidence, …) | Must | Live |
| FR-14 | Improvement proposals with owner, mechanism, success metric, expected impact method | Must | Live |
| FR-15 | Human approval required before treating Act as authorized | Must | Live (UI + flags) |
| FR-16 | PDCA Plan / Act create; baseline capture; complete with post value | Must | Live |
| FR-17 | Evaluation (Learn): baseline vs post; **no fabricated organizational learning** | Must | Live |
| FR-18 | Persist investigation payload + hypotheses + evidence rows | Must | Live |
| FR-19 | Autonomous scan: detect misses / worsening; optional auto-investigate | Should | Live v1 |
| FR-20 | D1x deep dive: monthly series, changepoint, subject reply drill | Should | Live |
| FR-21 | Cross-filter drill (region ↔ department ↔ subject) on charts | Should | Live |
| FR-22 | Mock mode when Didban connection is absent | Must | Live |

**Out of scope (MVP):** Causal identification (DoWhy), PM4Py process mining, province RBAC, chat challenge UI, Prefect scheduler, RAG over regulations.

---

## 3. Non-functional requirements

| ID | Category | Requirement |
| --- | --- | --- |
| NFR-01 | Integrity | KPI values must be reproducible from SQL/Python; LLM must not invent metrics |
| NFR-02 | Epistemics | System must distinguish facts, associations, hypotheses, and insufficient evidence |
| NFR-03 | Safety | No causal claims without validated evidence; recommendations gated on validator |
| NFR-04 | Privacy | No raw case text / PII to LLM; Didban access read-only |
| NFR-05 | Isolation | Must not modify AiTicket .NET API or Didban write paths |
| NFR-06 | Swapability | App DB, narrative provider, and facts repository behind clear interfaces |
| NFR-07 | Auditability | Investigations, hypotheses, evidence, plans, and actions persisted with timestamps |
| NFR-08 | UX | Persian RTL first; management language without unexplained English jargon |
| NFR-09 | Availability (pilot) | Single HQ instance; mock fallback for demos without Didban |
| NFR-10 | Performance (pilot) | Interactive investigate for MVP KPIs within interactive HQ wait tolerance (~tens of seconds OK for deep path) |
| NFR-11 | Testability | Deterministic unit tests for KPI math, contribution, evidence validator, planner/report |
| NFR-12 | Extensibility | New KPIs via semantic registry; new agents via contracts + approved tools |
| NFR-13 | Security (next) | Enterprise auth, RBAC by org scope, secrets outside repo |
| NFR-14 | Observability (next) | Structured logs, OpenTelemetry, investigation lineage |

---

## 4. Technical requirements

| ID | Requirement |
| --- | --- |
| TR-01 | Backend: FastAPI, Python 3.12, typed Pydantic request/response models |
| TR-02 | Frontend: Next.js App Router, TypeScript strict enough for OpenAPI client usage |
| TR-03 | Didban connector: parameterized SQL only; period filters centralized |
| TR-04 | App DB schema: investigations, hypotheses, evidence, plans, actions (baseline/post), kpi_targets, kpi_snapshots, fishbone_diagrams |
| TR-05 | Semantic KPI registry is single source of formula/unit/target defaults |
| TR-06 | Agents access data **only** through `ApprovedAnalyticalTools` |
| TR-07 | Chief builds structured `InvestigationPlanner` tasks + agent plan |
| TR-08 | Rate KPIs expose numerator/denominator and `build_kpi_observation` fields |
| TR-09 | Voice-noise contribution uses deviation pull vs target (pp), not volume alone |
| TR-10 | Management report must emit sections A–J plus backward-compatible flat fields |
| TR-11 | Evidence validator returns `ok`, `blocking[]`, `warnings[]`, `publishAsEvidenceBased` |
| TR-12 | Optional LLM via `LLM_BASE_URL` / `LLM_API_KEY` / `LLM_MODEL` (OpenAI-compatible) |
| TR-13 | Config via environment / `.env` (Didban connection string gitignored) |
| TR-14 | API versioned under `/v1/*` |
| TR-15 | Automated tests under `backend/tests/` for math, validator, planner/report |

### Key APIs

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/v1/overview` | KPI cards + meta |
| POST | `/v1/investigate` | Full investigation (+ optional persist) |
| POST | `/v1/autonomous/scan` | Detect alerts; optional auto-investigate |
| POST/GET | `/v1/pdca/plans`, `/v1/pdca/actions` | Plan/Act |
| POST | `/v1/pdca/actions/{id}/complete` | Post value + Learn |
| GET | `/v1/agents` | Agent contracts roster |
| GET/PUT | `/v1/fishbone` | Persist Ishikawa |

---

## 5. User stories

### HQ executive / quality lead

| ID | Story | Acceptance criteria |
| --- | --- | --- |
| US-01 | As an HQ lead, I want to see national KPIs vs target for the last month so I know what needs attention. | Overview shows value, target gap, dual deltas, tone. |
| US-02 | As an HQ lead, I want a management summary (what / where / hypotheses / what to do / unknowns) so I can brief leadership without raw SQL. | Report sections A–J present; root cause not claimed unless verified. |
| US-03 | As an HQ lead, I want to know what we still do not know so we avoid overconfident decisions. | Section H + evidence validation panel visible. |

### HQ analyst

| ID | Story | Acceptance criteria |
| --- | --- | --- |
| US-04 | As an analyst, I want to investigate a KPI and see geographic/org contribution so I can prioritize units. | Contribution charts + rate table when measure is `kpi_rate`. |
| US-05 | As an analyst, I want related KPIs suggested for root-cause context so I do not analyze in isolation. | Related KPI discovery + charts; relationship type not labeled as causation. |
| US-06 | As an analyst, I want process delay context and an honest link to N1 so I do not blame stages without case evidence. | Process charts + case association status `ASSOCIATION` or `INSUFFICIENT_EVIDENCE`. |
| US-07 | As an analyst, I want a fishbone of hypotheses with evidence badges so the team can challenge assumptions. | Fishbone + hypothesis `evidenceStatus` badges. |
| US-08 | As an analyst, I want to drill region/department/subject and refresh related charts under one filter. | Cross-filter drill updates investigation bundle. |

### Improvement / process owner

| ID | Story | Acceptance criteria |
| --- | --- | --- |
| US-09 | As a process owner, I want AI-drafted actions with owner and success metric so I can approve or reject them. | Recommendations include mechanism, ownerHint, successMetric, impact method; require human approval. |
| US-10 | As a process owner, I want to register a Plan/Act with baseline KPI so later we can measure effect. | Create plan/action stores baseline; complete stores post + delta. |
| US-11 | As a process owner, I want Learn to say “no reliable learning yet” when baseline/post is missing so we never invent PDCA success. | Evaluation narrative refuses fabricated learning. |

### Autonomous monitoring

| ID | Story | Acceptance criteria |
| --- | --- | --- |
| US-12 | As an HQ ops role, I want an on-demand scan of KPIs that miss target or worsen so I can launch investigations. | Autonomous scan returns ranked alerts; optional investigate. |

---

## 6. MVP KPI set

| Code | Id | Name |
| --- | --- | --- |
| A1 | `total-requests` | حجم کل پرونده‌ها |
| A2 | `total-complaints` | تعداد شکایت‌ها |
| A2s | `complaint-share` | سهم شکایت |
| D1c | `d1-complaint` | درصد شکایت دارای پاسخ کتبی |
| D1x | `d1-complaint-ex-voice` | شکایت پاسخ‌داده‌شده بدون پیام صوتی |
| N1 | `voice-noise-share` | سهم پیام صوتی غیرقابل پیگیری |

---

## 7. Quick start

### Backend

```bash
cd intelligence-platform/backend
# optional: .env with DIDBAN_CONNECTION_STRING
../.tools/python312/python.exe -m pip install -r requirements.txt
../.tools/python312/python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8091
```

Without Didban connection → **mock** aggregates.

### Frontend

```bash
cd intelligence-platform/frontend
npm install
INTELLIGENCE_API_PROXY_TARGET=http://127.0.0.1:8091 npm run dev -- --port 3010 --hostname 127.0.0.1
```

Open http://127.0.0.1:3010

### Tests

```bash
cd intelligence-platform/backend
../.tools/python312/python.exe -m pytest tests/ -q
```

---

## 8. Governance rules (non-negotiable)

1. Didban is **read-only**.
2. LLM never calculates KPIs and never sees raw case text.
3. No confirmed root cause without evidence requirements satisfied.
4. Volume share ≠ rate contribution; deltas must state relative % vs percentage points.
5. PDCA Learn must not fabricate prior organizational learning.
6. Recommendations that fail evidence validation are not published as evidence-based conclusions.
