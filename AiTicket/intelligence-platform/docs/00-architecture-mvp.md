# Organizational Intelligence Platform — MVP Architecture

**Status:** Confirmed decisions + first implementation slice  
**Scope:** National HQ pilot · Behzisti Didban + AiTicket dictionary  
**Location:** `AiTicket/intelligence-platform/` (3rd app; `.NET` left as-is)

---

## Confirmed decisions

| Topic | Decision |
| --- | --- |
| Placement | New app under `AiTicket/intelligence-platform/` |
| Frontend | Next.js + React, reuse `web` KpiCard / filters / ECharts RTL look |
| Backend | New FastAPI Didban connector (leave `AiTicket.Api` .NET unchanged) |
| Org scope | National HQ only (no province RBAC yet) |
| Auth | Open like current dashboards; RBAC later |
| AI | Free external models via gateway; aggregates only (no PII / case text) |
| PDCA storage | **Plan/Act in new app DB**; Didban remains read-only Check/Do facts |
| Reference KPIs | Behzisti Didban + `docs/04-kpi-dictionary.md` / `docs/16-decision-kpi-priority.md` |
| Social Security screenshots | Ignored |

## Recommended (accepted): Plan/Act in app DB

Didban has execution facts (`Cookie`, `CookieFlow`, …) but **no** durable targets, improvement plans, owners, deadlines, or action outcomes.  
MVP therefore:

- **Check / Do facts** → read-only Didban SQL  
- **Plan / Act + investigations / evidence / recommendations** → SQLite app DB (swap to PostgreSQL later without changing API contracts)

## Logical architecture (MVP)

```text
[Next.js Intelligence Front :3010]
        |  HTTP OpenAPI
[FastAPI Intelligence API :8090]
   |                      |
   | read-only            | read/write
   v                      v
[DidehbanDb SQL Server]  [App DB SQLite]
   Cookie/Flow/...        plans, actions,
                          investigations,
                          evidence, narrative
        |
        v (optional)
[Free LLM gateway]  ← aggregates + structured findings only
```

**Principle:** LLM never calculates KPIs and never sees raw case text. SQL + Python produce numbers; LLM narrates approved aggregates.

## MVP KPI set (feasible now)

| Code | Id | Name |
| --- | --- | --- |
| A1 | `total-requests` | حجم کل پرونده‌ها |
| A2 | `total-complaints` | تعداد شکایت‌ها |
| A2s | `complaint-share` | سهم شکایت |
| D1c | `d1-complaint` | درصد شکایت دارای پاسخ کتبی |
| D1x | `d1-complaint-ex-voice` | شکایت پاسخ‌داده‌شده بدون پیام صوتی |
| N1 | `voice-noise-share` | سهم پیام صوتی غیرقابل پیگیری از شکایت‌ها |

Deferred until business sign-off: B1/B2 resolution, SLA, causal DoWhy, process mining, autonomous scheduler.

## First working slice (this delivery)

1. FastAPI health + Didban probe  
2. KPI list + values (current vs prior period)  
3. Investigation: contribution by province (`Inform.Region`) and department  
4. Deterministic findings + optional free-LLM narrative  
5. Persist investigation; create Plan/Act rows in app DB  
6. Next front: KPI cards + investigation workspace  

## D1x deep dive (added)

For KPI `d1-complaint-ex-voice`:

- 12-month monthly D1x series from Didban  
- Single mean-shift change-point (associative timing only)  
- Subject reply-rate drill (ex-voice) + voice-noise contrast row (SubjectId 357)  
- UI charts: series with change mark + subject rate bars  

Live wiring: `backend/.env` from .NET user-secrets `aiticket-api-didban-readonly` (gitignored).

## Swap points

| Concern | Interface | Current | Future swap |
| --- | --- | --- | --- |
| Facts source | `DidbanRepository` | Direct SQL | Mirror warehouse / .NET proxy |
| App state | `AppRepository` | SQLite | PostgreSQL |
| Narrative | `NarrativeService` | Rule-based + optional LLM | Private vLLM |
| Front | OpenAPI client | Next app | Other consumers |

## Multi-agent orchestration (scaffolded)

`ChiefOrchestrator` delegates to typed agents (calculations outside LLM):

| Agent | Status |
| --- | --- |
| KPI Analyst | Live — Detect vs **app-DB targets** + prior + contribution + D1x deep dive |
| Root Cause Analyst | Hypotheses only — refuses unsupported causation |
| Process Analyst | **Live proxy** — CookieFlowDelayTime by status/department (PM4Py later) |
| Text Analyst | Stubbed (aggregates-only / PII policy) |
| Improvement Analyst | Live proposals from KPI/process/hypotheses — human approval |
| Evaluation Analyst | **Learn loop** — baseline vs post on completed actions |

Also: **investigative question engine** (auto Q&A), `kpi_targets` seed table, Act baseline auto-capture + `/complete`.

Output: `agentTrace` + `investigativeQuestions` + `managementReport` (Detect→Learn).

## Target architecture

See [`01-target-architecture.md`](./01-target-architecture.md) for the 9-layer hybrid vision (Autonomous + Interactive), stack recommendations, and adoption roadmap. MVP stays FastAPI + Didban + app DB; LangGraph/Prefect/Qdrant/DoWhy/PM4Py are swap points—not day-one requirements.

**Staged delivery:** [`03-implementation-roadmap.md`](./03-implementation-roadmap.md) — Phase 1 data/KPI foundation first; do not jump to eight fully autonomous agents or Phase 4 causal stack early.

**Semantic KPI layer (Phase 1):** `backend/app/semantic/kpi_registry.json` — formulas, dimensions, default targets; historical snapshots in `kpi_snapshots`.

## Non-goals (MVP)

- Claiming causation from contribution alone  
- Writing to Didban  
- RBAC / province isolation  
- Full LangGraph / multi-LLM debate loops (orchestrator is deterministic Python today)  
- Document RAG / Qdrant  
 
