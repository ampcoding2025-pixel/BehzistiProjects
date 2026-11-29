# Agent Contracts — Hierarchical Multi-Agent Design

**Design choice:** One **Chief AI Analyst** coordinates specialists. Specialists do **not** independently open ad-hoc DB sessions or publish final recommendations. They use **approved tools** only and return **structured outputs**. The Chief builds the investigation plan, merges evidence, and owns the management story.

**Principle:** LLM (when used) reasons over aggregates produced by tools — it never calculates KPI values and never becomes the source of truth.

---

## Agent 1 — Chief AI Analyst (Orchestrator)

| Field | Contract |
| --- | --- |
| Id | `chief` / class `ChiefOrchestrator` |
| Role | Central coordinator |
| May query DB directly | **No** — uses overview + agent outputs |
| May recommend | **Yes** — final `managementReport.whatToDo` after Improvement proposals |
| Inputs | Management question / autonomous alert / `kpiId` + period filters |
| Outputs | Investigation plan, `agentTrace`, merged findings/evidence, `managementReport`, narrative |

**Responsibilities**
- Understand the KPI and its business definition (from overview + targets).
- Decide whether statistical, process, causal (hypotheses), or text analysis is needed.
- Create an investigation plan (ordered agent ids).
- Delegate to specialists; skip agents not in the plan.
- Combine findings; surface contradictions as limitations.
- Generate the final management story with evidence.
- Gate recommendations: only Improvement drafts actions; Chief publishes them in the report.

**Example plan (KPI drop 85% → 65%)**
1. KPI Analyst — quantify deviation vs target/prior  
2. Statistical Analyst — changepoint / concentration signals  
3. Process Analyst — workflow delay concentrations  
4. Root Cause (Causal stub) — hypotheses only  
5. Improvement Analyst — interventions  
6. Evaluation Analyst — Learn baseline/post context  

---

## Agent 2 — KPI Performance Analyst

| Field | Contract |
| --- | --- |
| Id | `kpi` |
| May recommend | **No** |
| Approved tools | `get_target`, `contribution`, `d1x_monthly_series`, `d1x_subject_drill` |
| Structured outputs | `kpi`, `target`, `contribution`, `deepDive` (series/subjects; no changepoint) |

**Responsibilities**
- Compare actual vs targets and current vs historical periods.
- Identify deviations and negative trends.
- Flag KPIs at risk of missing targets (`missesTarget`, `gapToTarget`).
- Determine which org units / regions / subjects contribute most (Pareto).

**Tools (approved)** — SQL aggregates via Didban semantic queries + app `kpi_targets` (Pandas/SciPy later for local frames; no free SQL).

---

## Agent 3 — Statistical Analyst

| Field | Contract |
| --- | --- |
| Id | `statistical` |
| May recommend | **No** |
| Approved tools | Series already in context; `detect_mean_shift_changepoint` (SciPy/Statsmodels later) |
| Structured outputs | `changepoint`, `concentration`, `riskSignals` |

Runs only when Chief puts `statistical` on the plan.

---

## Other agents (summary)

| Id | May recommend | Approved tools | Notes |
| --- | --- | --- | --- |
| `process` | No | `process_flow_delays` | CookieFlow delay proxy |
| `root_cause` | No | context only | Hypotheses; no DoWhy yet |
| `text` | No | none (stub) | Aggregates-only / PII policy |
| `causal` | No | deferred | Listed in roster; not scheduled yet |
| `improvement` | **Draft only** | context only | Proposals; human approval required |
| `evaluation` | No | app plans/actions | Learn baseline/post |

---

## Enforcement in code

- `ApprovedAnalyticalTools` is constructed by Chief and passed in `InvestigationContext.tools`.
- `AGENT_CONTRACTS` declares `may_recommend` and `allowed_tools`.
- Chief strips `recommendation` findings from non-improvement agents.
- Investigation plan is dynamic (`ChiefOrchestrator.plan_investigation`).
