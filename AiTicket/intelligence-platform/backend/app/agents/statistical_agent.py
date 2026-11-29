from __future__ import annotations

from typing import Any

from app.agents.base import BaseAgent
from app.agents.types import AgentResult, EvidenceItem, Finding, InvestigationContext


class StatisticalAnalystAgent(BaseAgent):
    """Statistical signals on approved aggregates — associations only, never causation."""

    agent_id = "statistical"
    agent_name = "Statistical Analyst"
    role = "Changepoint, concentration, and rule-based anomaly signals"

    def run(self, ctx: InvestigationContext) -> AgentResult:
        tools = ctx.tools
        if tools is None:
            return AgentResult(
                agent_id=self.agent_id,
                agent_name=self.agent_name,
                role=self.role,
                status="failed",
                summary="Approved tools not injected by Chief",
                error="missing_tools",
            )

        findings: list[Finding] = []
        evidence: list[EvidenceItem] = []
        deep = dict(ctx.shared.get("deepDive") or {})
        contribution = ctx.shared.get("contribution") or {}
        series = deep.get("series") or []

        changepoint = None
        if series:
            changepoint = tools.detect_mean_shift_changepoint(series)
            deep["changepoint"] = changepoint
            if changepoint.get("detected"):
                findings.append(
                    Finding(
                        id="stat-changepoint",
                        type="association",
                        title="نقطه تغییر میانگین (آماری)",
                        detail=(
                            f"حول «{changepoint.get('label')}»: "
                            f"{changepoint.get('meanBefore')} → {changepoint.get('meanAfter')} "
                            f"(روش: {changepoint.get('method')})"
                        ),
                        agent=self.agent_id,
                    )
                )
                evidence.append(
                    EvidenceItem(
                        id="ev-stat-cp",
                        kind="association",
                        claim=f"mean_shift@{changepoint.get('label')}",
                        support="Approved tool detect_mean_shift_changepoint on KPI series",
                        confidence="medium",
                        agent=self.agent_id,
                    )
                )
            else:
                findings.append(
                    Finding(
                        id="stat-changepoint-none",
                        type="observation",
                        title="نقطه تغییر معنادار یافت نشد",
                        detail=changepoint.get("reason") or "no_break",
                        agent=self.agent_id,
                    )
                )

        concentration: dict[str, Any] = {}
        for dim in ("region", "department"):
            rows = contribution.get(dim) or []
            if not rows:
                continue
            top3 = sum(float(r.get("share_percent") or 0) for r in rows[:3])
            concentration[dim] = {
                "top3SharePercent": round(top3, 1),
                "topName": rows[0].get("name"),
                "topSharePercent": rows[0].get("share_percent"),
            }
            if top3 >= 50:
                findings.append(
                    Finding(
                        id=f"stat-conc-{dim}",
                        type="association",
                        title=f"تمرکز سهم ({dim})",
                        detail=f"سه ردیف برتر ≈ {top3:.1f}٪ · اول: «{rows[0].get('name')}»",
                        agent=self.agent_id,
                    )
                )

        anomalies = tools.detect_kpi_anomalies(
            ctx.kpi,
            series=series or None,
            concentration=concentration or None,
            changepoint=changepoint,
        )
        for a in anomalies:
            findings.append(
                Finding(
                    id=a["id"],
                    type="association",
                    title=f"Anomaly: {a['rule']}",
                    detail=f"[{a['severity']}] {a['detail']}",
                    agent=self.agent_id,
                )
            )
        if anomalies:
            evidence.append(
                EvidenceItem(
                    id="ev-anomalies",
                    kind="association",
                    claim=f"{len(anomalies)} anomaly rule(s) fired",
                    support="Approved tool detect_kpi_anomalies",
                    confidence="medium",
                    agent=self.agent_id,
                )
            )

        risk_signals = sorted({a["rule"] for a in anomalies})
        if ctx.kpi.get("missesTarget") and "target_breach" not in risk_signals and "severe_target_breach" not in risk_signals:
            risk_signals.append("misses_target")

        ctx.shared["deepDive"] = deep or None
        ctx.shared["statistical"] = {
            "changepoint": changepoint,
            "concentration": concentration,
            "anomalies": anomalies,
            "riskSignals": risk_signals,
        }

        return AgentResult(
            agent_id=self.agent_id,
            agent_name=self.agent_name,
            role=self.role,
            status="completed",
            summary=(
                f"آماری تکمیل شد · anomalies={len(anomalies)}"
                + (f" · changepoint={'yes' if changepoint and changepoint.get('detected') else 'no'}")
            ),
            findings=findings,
            evidence=evidence,
            outputs=ctx.shared["statistical"],
            decisions_made=[
                "mean_shift_changepoint",
                "contribution_concentration",
                "rule_based_anomaly_detection",
            ],
            needs_human_approval=[],
            next_agents_suggested=[],
        )
