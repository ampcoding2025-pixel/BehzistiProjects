# Architecture — Organizational Intelligence Platform

**Audience:** Senior architect design review  
**Related:** [README](../README.md) · [MVP decisions](./00-architecture-mvp.md) · [Target vision](./01-target-architecture.md) · [Agent contracts](./02-agent-contracts.md) · [Roadmap](./03-implementation-roadmap.md)

---

## 1. Purpose and scope

Deliver a **national HQ** organizational intelligence capability that:

1. **Detects** KPI deviations vs official targets and prior periods  
2. **Investigates** with deterministic analytics and typed epistemic evidence  
3. **Explains** via structured management report (A–J) and optional LLM narrative over aggregates  
4. **Recommends** gated improvement actions for human approval  
5. **Learns** via PDCA baseline/post — never invents learning  

**In scope (MVP):** Didban complaint/request KPIs, interactive + on-demand autonomous modes, app-local PDCA.  
**Out of scope (MVP):** Causal identification, process mining (PM4Py), multi-province RBAC, chat UX, Prefect scheduling, RAG.

---

## 2. Context diagram

```mermaid
C4Context
  title System context — Intelligence Platform

  Person(hq, "HQ Executive / Analyst", "National quality & ops")
  System(intel, "Intelligence Platform", "Next.js + FastAPI multi-agent analytics")
  System_Ext(didban, "Didban / DidehbanDb", "Operational ticket facts")
  System_Ext(aiticket, "AiTicket .NET API", "Existing product — unchanged")
  System_Ext(llm, "Optional LLM gateway", "Narration only")

  Rel(hq, intel, "Investigates KPIs, Plan/Act")
  Rel(intel, didban, "Read-only SQL aggregates")
  Rel(intel, llm, "Aggregates + findings JSON")
  Rel_Back(aiticket, didban, "Existing write/read paths — not used by this app")
```

If C4 Mermaid is unavailable in a viewer, use the logical diagram in §4.

---

## 3. Architectural principles

| # | Principle | Implication |
| --- | --- | --- |
| P1 | LLM is not the calculator | KPI math in SQL/Python (`kpi_math`, repository) |
| P2 | Approved tools only | Specialists never open ad-hoc connections |
| P3 | Epistemic honesty | Facts ≠ associations ≠ hypotheses ≠ causal claims |
| P4 | Didban read-only | Plan/Act/targets/evidence in app DB |
| P5 | Isolation from .NET | Third app under `AiTicket/`; no rewrite of AiTicket.Api |
| P6 | Swap points over rewrites | Repository / AppRepository / NarrativeService interfaces |
| P7 | Gate before publish | `evidence_validator` soft-blocks evidence-based recommendations |
| P8 | Staged delivery | No big-bang LangGraph/DoWhy/PM4Py/Qdrant |

---

## 4. Logical architecture

```mermaid
flowchart TB
  subgraph UX["Layer 1 — UX"]
    NEXT["Next.js RTL workspace :3010"]
  end

  subgraph ORCH["Layer 2 — Orchestration"]
    CHIEF["ChiefOrchestrator"]
    PLAN["InvestigationPlanner"]
  end

  subgraph AG["Layer 3 — Specialist agents"]
    KPI["KPI"]
    STAT["Statistical"]
    PROC["Process"]
    RC["Root Cause"]
    IMP["Improvement"]
    EVAL["Evaluation"]
    TXT["Text stub"]
  end

  subgraph ENG["Layer 4 — Analytical engine"]
    TOOLS["ApprovedAnalyticalTools"]
    MATH["kpi_math / contribution / changepoint / anomaly"]
    ASSOC["case-level voice association"]
    RPT["management_report A–J"]
    VAL["evidence_validator"]
    NAR["NarrativeService"]
  end

  subgraph SEM["Layer 5 — Semantic"]
    REG["kpi_registry.json"]
  end

  subgraph DATA["Layer 6–8 — Data & PDCA"]
    DID[("Didban SQL Server READ-ONLY")]
    APP[("App SQLite → PostgreSQL later")]
  end

  NEXT -->|OpenAPI /v1| CHIEF
  CHIEF --> PLAN
  CHIEF --> KPI & STAT & PROC & RC & IMP & EVAL
  KPI & STAT & PROC & EVAL --> TOOLS
  TOOLS --> MATH & ASSOC
  TOOLS --> DID
  TOOLS --> APP
  CHIEF --> REG
  CHIEF --> RPT & VAL & NAR
  CHIEF --> APP
  TXT -.-> CHIEF
```

### Layer mapping (target vs now)

| Layer | Target | Current |
| --- | --- | --- |
| UX | Executive dashboard, chat, PDCA | Investigation workspace + PDCA acts |
| Orchestration | LangGraph + scheduler | Deterministic Chief + on-demand autonomous scan |
| Agents | 8 analysts | 6 live/partial + text stub + causal deferred |
| Analytical engine | Pandas/SciPy/DoWhy/PM4Py | SQL + Python math + CookieFlow proxy + association |
| Semantic | Full dictionary + DQ | Registry v1 + targets |
| Integration | ETL / events | Direct read-only Didban |
| Knowledge | Qdrant / RAG | Persisted investigation + evidence tables |
| PDCA | Full ops workflow | Plans/actions + baseline/post Learn |
| Security | IdP + RBAC + OTel | Open HQ pilot |

---

## 5. Runtime components

| Component | Path | Responsibility |
| --- | --- | --- |
| Next frontend | `frontend/` | Overview, investigate, drill, fishbone, PDCA UI |
| FastAPI app | `backend/app/main.py` | HTTP, DI, CORS |
| Routes | `backend/app/api/routes.py` | `/v1/*` contracts |
| ChiefOrchestrator | `backend/app/agents/orchestrator.py` | Plan, run agents, merge, report, validate |
| ApprovedAnalyticalTools | `backend/app/agents/tools.py` | Sole data facade for agents |
| DidbanRepository | `backend/app/didban/repository.py` | Aggregates, contribution, process, association |
| AppRepository | `backend/app/db/app_db.py` | Targets, PDCA, investigations, hypotheses, evidence |
| InvestigationPlanner | `backend/app/services/investigation_planner.py` | Structured analytical task plan |
| management_report | `backend/app/services/management_report.py` | Sections A–J |
| evidence_validator | `backend/app/services/evidence_validator.py` | Deterministic consistency gate |

---

## 6. Investigation sequence

```mermaid
sequenceDiagram
  actor User
  participant UI as Next.js
  participant API as FastAPI
  participant Chief as ChiefOrchestrator
  participant Agents as Specialist agents
  participant Tools as ApprovedAnalyticalTools
  participant Didban as Didban RO
  participant AppDB as App DB

  User->>UI: Select KPI + period
  UI->>API: POST /v1/investigate
  API->>Chief: investigate(kpiId, filter)
  Chief->>AppDB: targets (via overview)
  Chief->>Didban: volume / KPIs (via tools)
  Chief->>Chief: build agent plan + structured planner
  loop Each agent in plan
    Chief->>Agents: run(ctx)
    Agents->>Tools: approved tool calls
    Tools->>Didban: SQL aggregates
    Tools->>AppDB: targets / plans / actions
    Agents-->>Chief: findings + evidence + shared outputs
  end
  Chief->>Chief: related KPIs + validate + report A–J
  Chief->>Chief: optional narrative (aggregates)
  alt persist=true
    Chief-->>API: result
    API->>AppDB: investigation + hypotheses + evidence + fishbone
  end
  API-->>UI: InvestigationResponse
  UI-->>User: A–J report, charts, badges, PDCA actions
```

---

## 7. Data architecture

### 7.1 Facts plane (Didban — read-only)

Primary entities used:

- `Cookie` — cases/tickets (subject class, subject, region, department, …)  
- `CookieFlow` — workflow steps + `CookieFlowDelayTime`  
- Dimension tables — region, department, status, subject  

**Rules:** parameterized filters only; no writes; mock mode when connection missing.

### 7.2 Control plane (App DB)

| Store | Content |
| --- | --- |
| `kpi_targets` | Official targets, higherIsBetter |
| `kpi_snapshots` | Historical overview captures |
| `investigations` | Full investigation payload JSON |
| `investigation_hypotheses` | Structured hypotheses + `evidence_status` |
| `investigation_evidence` | Structured evidence items |
| `plans` / `actions` | PDCA with baseline/post/outcome_delta |
| `fishbone_diagrams` | Persisted Ishikawa |

**Swap:** SQLite → PostgreSQL without changing API contracts.

### 7.3 Semantic plane

`backend/app/semantic/kpi_registry.json` defines KPI ids, labels, formulas, units, default targets, deep-dive hints. Runtime observation built by `kpi_math.build_kpi_observation`.

---

## 8. Analytical contracts (critical)

| Concern | Contract |
| --- | --- |
| Rate KPI value | e.g. N1 = `100 × SubjectId_357 complaints / complaints` |
| Target gap | Absolute (percentage points when unit=% ) |
| `deltaRelativePercent` | `100 × (curr − prior) / \|prior\|` |
| `deltaPercentagePoints` | `curr − prior` for percent KPIs |
| Volume contribution | Count share — **not** sufficient for rate KPIs |
| Rate contribution | Segment rate + `deviationPullVsTargetPp` |
| Process delays | Association / proxy — not SLA truth |
| Case association | Voice vs non-voice delay compare — **ASSOCIATION** or **INSUFFICIENT_EVIDENCE** only |
| Root cause | Default `insufficient_evidence` until causal_supported / human_verified |
| PDCA Learn | Requires measurable baseline **and** post; else explicit “no reliable learning” |

---

## 9. Management report structure (A–J)

| Section | Content |
| --- | --- |
| A | Executive summary — value, target, gaps, trend, severity, data-quality gate |
| B | What happened — verified figures |
| C | Where — geo / org / stages / case association status |
| D | Contribution — quantified; states volume vs rate method |
| E | Hypotheses — evidence status, confidence, validation needs |
| F | Likely root cause — only if confirmed; else explicit not established |
| G | What management should do — owner, priority, metric, impact |
| H | What we do not know |
| I | PDCA Plan/Do/Check/Act framing |
| J | Learning from previous actions — historical only |

---

## 10. Agent model

Hierarchical: **Chief** plans and publishes; specialists return structured findings.

| Agent | May recommend | Tools | Status |
| --- | --- | --- | --- |
| Chief | Yes (after Improvement) | orchestration only | Live |
| KPI | No | contribution, voice rate contribution, D1x, related KPIs | Live |
| Statistical | No | changepoint, anomalies | Partial |
| Process | No | process_flow_delays, case_level_process_association | Live |
| Root Cause | No | context only | Hypotheses only |
| Improvement | Draft only | context | Live |
| Evaluation | No | list_plans, list_actions | Live |
| Text | No | none | Stubbed |
| Causal | No | — | Deferred |

Full contracts: [`02-agent-contracts.md`](./02-agent-contracts.md).

---

## 11. Security & privacy (current + next)

| Topic | Now | Next |
| --- | --- | --- |
| AuthN/Z | Open HQ pilot | Enterprise IdP + RBAC (national vs province) |
| Secrets | Local `.env` / user-secrets pattern | Vault / sealed config |
| Data to LLM | Aggregates + structured findings | Same; private vLLM preferred |
| Didban | Read-only account | Least privilege + query audit |
| Audit | Persisted investigations/actions | Immutable audit log + OTel |

---

## 12. Deployment topology (pilot)

```text
Browser
  → Next.js :3010
      → proxy /intelligence-api
          → FastAPI :8091
                → SQL Server Didban (RO)
                → SQLite app DB
                → optional LLM HTTPS egress
```

`.NET AiTicket.Api` continues independently; this platform does not replace it.

---

## 13. Quality attributes & risks

| Attribute | Approach | Main risk |
| --- | --- | --- |
| Correctness | Tests on math/validator/planner; dual deltas | Mislabeling relative % as pp |
| Trust | Epistemic tags + validator + section H | User over-reads hypotheses as causes |
| Maintainability | Tool facade + registry | Ad-hoc SQL creeping into agents |
| Evolvedability | Swap points documented | Premature LangGraph/DoWhy adoption |
| Operability | Mock mode + health | Zombie ports / stale API processes in local devops |

---

## 14. Evolution roadmap (architect view)

1. **Stabilize** Phase 1–2 analytics + evidence honesty *(current)*  
2. **Schedule** autonomous Detect (Prefect) + Statistical agent hardening  
3. **Productize** auth/RBAC, PostgreSQL, OTel  
4. **Deepen** PM4Py event logs + experiment design → DoWhy  
5. **Optional** LangGraph debate, RAG, chat challenge UX  

Do **not** invert this order.

---

## 15. Review checklist for senior architect

- [ ] Accept P1–P8 principles for HQ MVP  
- [ ] Confirm Didban remains read-only and .NET isolation  
- [ ] Confirm SQLite→PostgreSQL swap strategy  
- [ ] Confirm LLM boundary (narration only)  
- [ ] Confirm A–J report + epistemic model as management contract  
- [ ] Confirm deferred items: causal, PM4Py, RBAC, scheduler  
- [ ] Sign off MVP KPI set and N1 rate-contribution semantics  

---

## 16. Contact / ownership (fill in)

| Role | Name | Notes |
| --- | --- | --- |
| Product owner | | HQ quality / ops |
| Tech lead | | Intelligence platform |
| Data owner | | Didban |
| Security | | IdP / RO account |
