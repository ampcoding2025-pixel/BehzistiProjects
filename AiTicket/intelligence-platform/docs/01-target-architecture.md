# Target Architecture — Hybrid Organizational Intelligence Platform

**Principle:** The LLM is the reasoning/coordination engine, **not** the calculator or source of truth. SQL, Python, stats, causal methods, and process mining do the analytical work.

**Deployment:** Hybrid (interactive HQ UI + autonomous monitor). Same analytical engine, KPI definitions, evidence store, and PDCA workflow for both modes.

---

## Two operating modes

| Mode | Behavior | Status now |
| --- | --- | --- |
| **Interactive Analyst** | Select KPI → investigate → challenge findings → Plan/Act | **Live** (`POST /v1/investigate` + Next workspace) |
| **Autonomous Analyst** | Scan KPIs vs targets → raise alerts → optional auto-investigations | **Live v1** (`POST /v1/autonomous/scan`) — on-demand; Prefect/scheduler later |

---

## Nine logical layers → current mapping

| # | Layer | Target | Current MVP |
| --- | --- | --- | --- |
| 1 | UX | Executive dashboard, chat, PDCA, reports | Next.js RTL workspace (KPI cards, investigate, Plan/Act) — chat later |
| 2 | AI Orchestration | Autonomous triggers + interactive + LangGraph | Deterministic `ChiefOrchestrator` (+ autonomous scan) |
| 3 | Specialized Agents | 8 analysts | 6 agents live/stub; Statistical & Causal deferred |
| 4 | Analytical Engine | Pandas/SciPy/ML/DoWhy/PM4Py/NLP | SQL Didban + Python contribution/changepoint/CookieFlow proxy |
| 5 | Semantic Layer | KPI dictionary, rules, hierarchy, DQ | Seeded `kpi_targets` + docs dictionary; DQ later |
| 6 | Data Integration | Read-only SQL, ETL, events, docs | Read-only Didban SQL connector only |
| 7 | Knowledge & Evidence | Regulations, RAG, vector search | Investigation payload + evidence objects; no Qdrant yet |
| 8 | PDCA | Plans, initiatives, eval | App DB plans/actions + baseline/post Learn |
| 9 | Security & Observability | RBAC, audit, lineage, OTel | Open HQ; health probe; RBAC/OTel later |

Several layers run in **one** FastAPI + Next deployable today.

---

## Recommended stack vs adoption

| Component | Recommended | Now | Next swap |
| --- | --- | --- | --- |
| Orchestration | LangGraph | Python `ChiefOrchestrator` | LangGraph when multi-step debate needed |
| LLM | GPT / private vLLM | Optional free gateway; aggregates only | Private model for HQ |
| Backend | FastAPI | FastAPI | — |
| Analysis | Pandas, DuckDB, SciPy | Python + SQL Server | DuckDB/Polars if local warehouse |
| Causal | DoWhy / EconML | Hypotheses only | After experiment design sign-off |
| Process | PM4Py | CookieFlowDelayTime proxy | PM4Py when event log export exists |
| Vector DB | Qdrant | — | After document policy cleared |
| App DB | PostgreSQL | SQLite | PostgreSQL (API contracts stable) |
| Scheduler | Prefect | Manual/on-demand autonomous scan | Prefect cron for Detect |
| Auth | Keycloak / enterprise IdP | Open | Enterprise IdP + RBAC |
| Dashboard | Power BI + React | React/ECharts | Keep; optional PBI embed later |

**Do not introduce every component at once.** Initial system = Python + FastAPI + SQL Server (Didban) + app DB + one LLM path.

---

## Agent roster

Hierarchical: **Chief AI Analyst** plans and merges; specialists use `ApprovedAnalyticalTools` only (see `docs/02-agent-contracts.md`).

| Agent | Role | Status |
| --- | --- | --- |
| Chief AI Analyst | Plan, delegate, merge, management story | Live |
| KPI Performance Analyst | Detect vs target/prior, contribution | Live |
| Statistical Analyst | Changepoint + concentration | Partial |
| Root Cause Analyst | Hypotheses; no false causation | Live (hypotheses only) |
| Process Analyst | Bottlenecks / delay proxies | Live proxy |
| Text & Sentiment | NLP on permitted text | Stubbed (PII policy) |
| Causal Analyst | DoWhy-style effects | Deferred |
| Improvement Analyst | Draft proposals only (gated) | Live |
| Evaluation Analyst | Baseline vs post Learn | Live |

---

## Roadmap (prioritized)

1. **Done** — Interactive investigate, targets/Detect, Learn baseline/post, Process proxy, investigative Q&A  
2. **Done (this slice)** — Autonomous scan API + UI trigger  
3. **Next** — Prefect/scheduled autonomous Detect; Statistical Analyst agent split; challenge/chat on findings  
4. **Later** — LangGraph, Qdrant/RAG, DoWhy, PM4Py, RBAC, PostgreSQL, OTel  
