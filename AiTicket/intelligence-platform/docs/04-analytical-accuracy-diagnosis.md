# Analytical accuracy diagnosis — voice-noise-share sample

**Date:** 2026-11-30  
**Sample KPI:** `voice-noise-share` (سهم پیام صوتی غیرقابل پیگیری)  
**Path:** `POST /v1/investigate` → `ChiefOrchestrator.investigate`

## Verified calculation facts

| Field | Implementation | Meaning |
|-------|----------------|---------|
| Value | `100 * SubjectId_357_complaints / complaints` | Rate (%) |
| Target gap | `value - target` | **Percentage points** |
| `deltaPercent` | `100 * (curr - prior) / abs(prior)` | **Relative % change**, NOT points |
| Contribution | `COUNT` complaints by region/dept | **Volume share**, NOT N1 rate |

## Root causes of sample-report defects

1. **Delta ambiguity** — UI/report label `deltaPercent` as if points; formula is relative %.
2. **Volume ≠ rate** — Tehran 29.7% complaint share treated as geography of N1 without computing provincial N1 rate or contribution to national deviation.
3. **Process delays mis-scoped** — Person/stage delays from all complaint flows attached to N1 fishbone without case-level link to SubjectId 357.
4. **Org-unit recommendation drift** — Top org-unit ranked by `max(avgDelay, share*10)` from complaint volume/delay; can recommend Qom while geo narrative cites Tehran.
5. **Related KPIs** — Registry/diagnostic edges + co-movement presented without relationship-type taxonomy (math vs semantic vs association).
6. **Weak recommendations** — “Close the gap”, “monitor centrally”, “review referral queue” lack mechanism, owner SLA, evidence IDs, and quantitative expected impact.
7. **higherIsBetter ignored** in some “بهبود/افت” labels for positive deltas on lower-is-better KPIs.
8. **No evidence consistency validator** before publishing management report.

## Priority fix order (implemented in this change set)

1. Deterministic KPI observation + dual delta fields + tests  
2. Rate-aware contribution for `voice-noise-share`  
3. Evidence statuses + recommendation gating + consistency validator  
4. Management report wording (facts vs hypotheses vs insufficient evidence)

## Next phases (implemented)

5. `InvestigationPlanner` + structured task plan in investigate response  
6. Case-level voice vs non-voice CookieFlow association tool (`ASSOCIATION` / `INSUFFICIENT_EVIDENCE` only)  
7. Management report sections **A–J** (`management_report.py`)  
8. Persist hypotheses/evidence rows in app SQLite on investigation save  
9. UI: evidence badges, validation panel, rate contribution tables, A–J report  
10. Honest PDCA Learn narrative (no fabricated organizational learning)
