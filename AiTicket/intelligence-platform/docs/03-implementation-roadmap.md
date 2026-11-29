# Implementation Roadmap — Staged Delivery

**Rule:** Do **not** start with eight fully autonomous agents. Prove data readiness first, then deepen the analytical engine, then AI orchestration, then causal/process mining, then full PDCA ops, then production scale.

| Phase | Focus | Est. | Current status |
| --- | --- | --- | --- |
| **1** | Data & KPI foundation | 3–5 w | **In progress / largely MVP-ready** |
| **2** | Analytical engine | 3–5 w | **MVP live** (monitor, Pareto, process proxy, changepoint) |
| **3** | AI Analyst | 4–6 w | **Partial** (Chief + agents; no LangGraph/RAG/chat yet) |
| **4** | Root-cause intelligence | 4–6 w | **Not started** (hypotheses only) |
| **5** | PDCA & improvement | 3–4 w | **Partial** (plans/actions + Learn baseline/post) |
| **6** | Production & scaling | 3–5 w | **Not started** |

---

## Phase 1 — Data and KPI foundation (highest priority)

| Work item | Status |
| --- | --- |
| Inventory source databases | Done for Didban (`DidehbanDb` read-only) |
| Define KPI formulas and targets | Done for MVP set; targets in app DB |
| Build semantic KPI layer | **Done v1** — `app/semantic/kpi_registry.json` |
| Create historical snapshots | **Done v1** — `kpi_snapshots` table + capture API |
| Organizational dimensions | **Done v1** — region / department / subject in registry |
| PDCA data model | Done — plans, actions, baseline/post, investigations |

**Deliverable:** Trusted, consistent KPI data for HQ MVP (expand coverage next).

---

## Phase 2 — Analytical engine

| Work item | Status |
| --- | --- |
| Automated KPI monitoring | Live — `POST /v1/autonomous/scan` |
| Trend and variance | Live — period delta + monthly trend |
| Pareto / contribution | Live — region / department / subject |
| Anomaly detection | Live v1 — target/delta/z-score/consecutive/concentration/mean-shift |
| Dept / geo drill-down | Live |
| Org dimension catalogs | Live — `GET /v1/semantic/dimensions/{region\|department\|subject\|status}` |
| Basic process analytics | Live proxy — CookieFlowDelayTime |

**Deliverable:** Engine that can investigate KPI deviations — **available now** for MVP KPIs.

---

## Phase 3 — AI Analyst

| Work item | Status |
| --- | --- |
| LangGraph orchestration | Later — deterministic Chief today |
| KPI + statistical agents | Live (hierarchical contracts) |
| Knowledge retrieval | Not started |
| Interactive AI analyst | Partial — investigate workspace; chat later |
| Evidence-backed stories | Live |
| Investigation history | Live — app DB |

---

## Phase 4 — Root cause intelligence

Deferred until experiment design + event-log export: causal graphs, DoWhy/EconML, PM4Py, confidence taxonomy beyond current epistemic tags.

---

## Phase 5 — PDCA and improvement management

Partial: AI proposals, Act ownership fields, before/after Learn. Still needed: formal approval workflow, progress monitoring UI, continuous learning loops.

---

## Phase 6 — Production and scaling

Hybrid model routing, RBAC/security, OTel/audit, performance tests, multi-unit rollout — after Phases 1–3 stabilize.

---

## Near-term execution order

1. Harden Phase 1 (registry coverage, snapshot retention, dimension catalogs from Didban)  
2. Finish Phase 2 gaps (richer anomaly rules, more process metrics)  
3. Phase 3 interactive chat + optional LangGraph — **only after** semantic KPIs stay trustworthy  
4. Do **not** pull Phase 4 causal stack early  
