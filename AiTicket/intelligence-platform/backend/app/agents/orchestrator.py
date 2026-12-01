from __future__ import annotations

from typing import Any

from app.agents.contracts import AGENT_CONTRACTS
from app.agents.evaluation_agent import EvaluationAnalystAgent
from app.agents.improvement_agent import ImprovementAnalystAgent
from app.agents.kpi_agent import KpiAnalystAgent
from app.agents.process_agent import ProcessAnalystAgent
from app.agents.root_cause_agent import RootCauseAnalystAgent
from app.agents.statistical_agent import StatisticalAnalystAgent
from app.agents.text_agent import TextAnalystAgent
from app.agents.tools import ApprovedAnalyticalTools
from app.agents.types import AgentResult, InvestigationContext
from app.db.app_db import AppRepository
from app.didban.filters import PeriodFilter
from app.didban.repository import DidbanRepository
from app.services.investigative_questions import answer_investigative_questions
from app.services.narrative import NarrativeService


class ChiefOrchestrator:
    """Chief AI Analyst — sole coordinator; specialists use approved tools only."""

    def __init__(
        self,
        repo: DidbanRepository,
        app_repo: AppRepository,
        narrative: NarrativeService,
    ):
        self.repo = repo
        self.app_repo = app_repo
        self.narrative = narrative
        self.tools = ApprovedAnalyticalTools(repo, app_repo)
        self.kpi_agent = KpiAnalystAgent()
        self.statistical_agent = StatisticalAnalystAgent()
        self.root_cause_agent = RootCauseAnalystAgent()
        self.process_agent = ProcessAnalystAgent()
        self.text_agent = TextAnalystAgent()
        self.improvement_agent = ImprovementAnalystAgent()
        self.evaluation_agent = EvaluationAnalystAgent(app_repo)
        self._registry = {
            "kpi": self.kpi_agent,
            "statistical": self.statistical_agent,
            "process": self.process_agent,
            "root_cause": self.root_cause_agent,
            "text": self.text_agent,
            "improvement": self.improvement_agent,
            "evaluation": self.evaluation_agent,
        }

    def plan_investigation(self, kpi: dict[str, Any]) -> list[str]:
        """Decide which specialists are required for this KPI alert/question."""
        from app.semantic.kpi_registry import get_kpi_def
        from app.services.investigation_planner import build_investigation_plan

        structured = build_investigation_plan(kpi)
        plan = ["kpi"]
        delta = kpi.get("deltaRelativePercent")
        if delta is None:
            delta = kpi.get("deltaPercent")
        kpi_def = get_kpi_def(kpi.get("id") or "") or {}
        needs_stats = bool(
            kpi.get("missesTarget")
            or kpi_def.get("deepDive") == "d1x"
            or (delta is not None and abs(float(delta)) >= 3)
        )
        if needs_stats:
            plan.append("statistical")
        process_needed = any(
            t.get("tool") in {"process_flow_delays", "case_level_process_association"}
            for t in (structured.get("tasks") or [])
        )
        if process_needed or kpi.get("missesTarget") or (
            delta is not None and abs(float(delta)) >= 3
        ):
            plan.append("process")
        plan.append("root_cause")
        # text stays off unless Chief explicitly enables (PII / aggregates policy)
        plan.append("improvement")
        plan.append("evaluation")
        return plan

    @staticmethod
    def build_structured_plan(kpi: dict[str, Any]) -> dict[str, Any]:
        from app.services.investigation_planner import build_investigation_plan

        return build_investigation_plan(kpi)

    @staticmethod
    def _enforce_contract(agent_id: str, result: AgentResult) -> AgentResult:
        contract = AGENT_CONTRACTS.get(agent_id)
        if contract and not contract.may_recommend:
            result.findings = [f for f in result.findings if f.type != "recommendation"]
            result.evidence = [e for e in result.evidence if e.kind != "recommendation"]
        return result

    def overview(self, filt: PeriodFilter, *, persist_snapshot: bool = False, trigger: str = "overview") -> dict[str, Any]:
        from app.services.investigation import InvestigationService
        from app.semantic.kpi_registry import list_dimensions, load_registry

        data = InvestigationService(self.repo, self.narrative).overview(filt)
        targets = {t["kpi_id"]: t for t in self.app_repo.list_targets()}
        enriched = []
        for kpi in data["kpis"]:
            row = dict(kpi)
            t = targets.get(kpi["id"])
            if t:
                target = {
                    "targetValue": t["target_value"],
                    "unit": t["unit"],
                    "higherIsBetter": bool(t["higher_is_better"]),
                    "source": t["source"],
                }
                row["target"] = target
                if row.get("value") is not None:
                    gap = float(row["value"]) - float(target["targetValue"])
                    row["gapToTarget"] = round(gap, 2)
                    row["missesTarget"] = gap < 0 if target["higherIsBetter"] else gap > 0
            enriched.append(row)
        data["kpis"] = enriched
        data["targets"] = list(targets.values())
        registry = load_registry()
        data["semantic"] = {
            "version": registry.get("version"),
            "scope": registry.get("scope"),
            "dimensions": list_dimensions(),
            "sourceSystems": registry.get("sourceSystems"),
        }
        if persist_snapshot:
            meta = data.get("meta") or {}
            snap_id = self.app_repo.save_kpi_snapshot(
                period_key=str(getattr(filt, "period", "1m") or "1m"),
                period_label=str(meta.get("periodLabel") or ""),
                from_date=meta.get("from"),
                to_date=meta.get("to"),
                source=str(meta.get("source") or self.repo.source),
                trigger=trigger,
                kpis=enriched,
                meta={"scope": meta.get("scope"), "domainNote": meta.get("domainNote")},
            )
            data["snapshotId"] = snap_id
        return data

    def autonomous_scan(
        self,
        filt: PeriodFilter,
        *,
        auto_investigate: bool = False,
        use_llm: bool = False,
        max_investigations: int = 3,
    ) -> dict[str, Any]:
        """Autonomous Analyst v1: Detect all KPI misses; optionally run interactive engine."""
        overview = self.overview(filt, persist_snapshot=True, trigger="autonomous_scan")
        alerts: list[dict[str, Any]] = []
        for kpi in overview["kpis"]:
            if not kpi.get("target") or kpi.get("value") is None:
                continue
            severity = "info"
            reasons: list[str] = []
            if kpi.get("missesTarget"):
                severity = "critical" if abs(float(kpi.get("gapToTarget") or 0)) >= 10 else "warning"
                reasons.append("misses_target")
            delta = kpi.get("deltaPercent")
            if delta is not None and abs(float(delta)) >= 5:
                hib = bool((kpi.get("target") or {}).get("higherIsBetter", True))
                worsening = float(delta) < 0 if hib else float(delta) > 0
                if worsening:
                    reasons.append("worsening_vs_prior")
                    if severity == "info":
                        severity = "warning"
            if not reasons:
                continue
            alerts.append(
                {
                    "kpiId": kpi["id"],
                    "label": kpi.get("label"),
                    "value": kpi.get("value"),
                    "target": kpi.get("target"),
                    "gapToTarget": kpi.get("gapToTarget"),
                    "deltaPercent": kpi.get("deltaPercent"),
                    "missesTarget": bool(kpi.get("missesTarget")),
                    "severity": severity,
                    "reasons": reasons,
                    "recommendedAction": "investigate",
                }
            )

        severity_rank = {"critical": 0, "warning": 1, "info": 2}
        alerts.sort(key=lambda a: (severity_rank.get(a["severity"], 9), -abs(float(a.get("gapToTarget") or 0))))

        investigations: list[dict[str, Any]] = []
        errors: list[dict[str, str]] = []
        if auto_investigate:
            for alert in alerts[: max(0, max_investigations)]:
                try:
                    full = self.investigate(alert["kpiId"], filt, use_llm=use_llm)
                    investigations.append(
                        {
                            "kpiId": alert["kpiId"],
                            "severity": alert["severity"],
                            "investigationId": full.get("investigationId"),
                            "managementReport": full.get("managementReport"),
                            "findingsCount": len(full.get("findings") or []),
                            "methodsUsed": full.get("methodsUsed"),
                            "result": full,
                        }
                    )
                except Exception as exc:  # noqa: BLE001
                    errors.append({"kpiId": alert["kpiId"], "error": str(exc)})

        return {
            "mode": "autonomous",
            "snapshotId": overview.get("snapshotId"),
            "meta": {
                **overview["meta"],
                "orchestrator": "ChiefOrchestrator",
                "autoInvestigate": auto_investigate,
                "maxInvestigations": max_investigations,
            },
            "summary": {
                "kpisScanned": len(overview["kpis"]),
                "kpisWithTargets": sum(1 for k in overview["kpis"] if k.get("target")),
                "alerts": len(alerts),
                "critical": sum(1 for a in alerts if a["severity"] == "critical"),
                "warning": sum(1 for a in alerts if a["severity"] == "warning"),
                "investigationsLaunched": len(investigations),
            },
            "alerts": alerts,
            "investigations": investigations,
            "errors": errors,
        }

    def investigate(self, kpi_id: str, filt: PeriodFilter, *, use_llm: bool = True) -> dict[str, Any]:
        from app.semantic.kpi_registry import preferred_chart_for
        from app.services.related_kpis import discover_related_kpis

        overview = self.overview(filt)
        kpi = next((k for k in overview["kpis"] if k["id"] == kpi_id), None)
        if kpi is None:
            raise ValueError(f"Unknown or missing KPI: {kpi_id}")

        plan = self.plan_investigation(kpi)
        structured_plan = self.build_structured_plan(kpi)
        ctx = InvestigationContext(
            kpi_id=kpi_id,
            filt=filt,
            use_llm=use_llm,
            overview=overview,
            kpi=kpi,
            tools=self.tools,
            investigation_plan=plan,
            structured_plan=structured_plan,
        )

        from app.services.investigation_planner import mark_task

        trace: list[AgentResult] = []
        for agent_id in plan:
            agent = self._registry.get(agent_id)
            if agent is None:
                continue
            result = self._enforce_contract(agent_id, agent.run(ctx))
            ctx.agent_results[agent_id] = result
            trace.append(result)
            if agent_id == "kpi":
                kpi = result.outputs.get("kpi") or kpi
                ctx.kpi = kpi
                mark_task(
                    structured_plan,
                    "kpi_observation",
                    status="done",
                    result_summary=result.summary,
                    evidence_status="OBSERVATION",
                )
                mark_task(
                    structured_plan,
                    "discover_related_kpis",
                    status="done",
                    result_summary="related KPIs ranked",
                    evidence_status="ASSOCIATION",
                )
                measure = ctx.shared.get("contributionMeasure")
                mark_task(
                    structured_plan,
                    "rate_contribution" if measure == "kpi_rate" else "volume_contribution",
                    status="done",
                    result_summary=f"contributionMeasure={measure}",
                    evidence_status="ANALYTICAL_FINDING",
                )
            elif agent_id == "process":
                assoc = ctx.shared.get("caseLevelAssociation") or {}
                tool = (
                    "case_level_process_association"
                    if assoc
                    else "process_flow_delays"
                )
                mark_task(
                    structured_plan,
                    tool,
                    status="done",
                    result_summary=result.summary,
                    evidence_status=str(
                        assoc.get("evidenceStatus") or "ASSOCIATION"
                    ),
                )
            elif agent_id == "evaluation":
                mark_task(
                    structured_plan,
                    "pdca_evaluation",
                    status="done",
                    result_summary=result.summary,
                    evidence_status="OBSERVATION",
                )
            elif agent_id == "root_cause":
                mark_task(
                    structured_plan,
                    "causal_readiness_check",
                    status="done",
                    result_summary="no causal claim without validation",
                    evidence_status="INSUFFICIENT_EVIDENCE",
                )

        # Prefer agent-discovered related KPIs (with whyRelated); fallback to service.
        related_kpis = ctx.shared.get("relatedKpis") or discover_related_kpis(
            kpi_id, overview.get("kpis") or []
        )
        # Tag relationship types so UI/report do not treat registry links as causation.
        for row in related_kpis:
            if row.get("isPrimary"):
                row["relationshipType"] = "primary"
            elif not row.get("relationshipType"):
                keys = " ".join(row.get("whyRelated") or [])
                if "یال تشخیصی" in keys:
                    row["relationshipType"] = "diagnostic_hypothesis"
                elif "هم‌خانواده" in keys or "رجیستری" in keys:
                    row["relationshipType"] = "semantic_registry"
                elif "هدف" in keys or "هم‌جهت" in keys:
                    row["relationshipType"] = "statistical_association"
                else:
                    row["relationshipType"] = "association"
                row["causallyValidated"] = False
        ctx.shared["relatedKpis"] = related_kpis

        # Normalize hypothesis evidence statuses for persistence / UI
        hyps = ctx.shared.get("hypotheses") or []
        assoc = ctx.shared.get("caseLevelAssociation") or {}
        for h in hyps:
            if not h.get("evidenceStatus"):
                status = str(h.get("status") or "hypothesis").lower()
                if status in {"causal_supported", "human_verified"}:
                    h["evidenceStatus"] = status.upper()
                elif "unlinked" in str(h.get("id") or ""):
                    h["evidenceStatus"] = str(
                        assoc.get("evidenceStatus") or "INSUFFICIENT_EVIDENCE"
                    )
                else:
                    h["evidenceStatus"] = "HYPOTHESIS"
            h.setdefault("confidence", h.get("strength") or "medium")
        ctx.shared["hypotheses"] = hyps

        questions = answer_investigative_questions(ctx.shared, kpi, overview)
        ctx.shared["investigativeQuestions"] = questions

        all_findings = [f.to_dict() for r in trace for f in r.findings]
        all_evidence = [e.to_dict() for r in trace for e in r.evidence]
        contribution = ctx.shared.get("contribution") or {"region": [], "department": [], "subject": []}
        deep = ctx.shared.get("deepDive")
        process = ctx.shared.get("process")
        statistical = ctx.shared.get("statistical")
        recommendations = ctx.shared.get("recommendations") or []

        from app.services.evidence_validator import validate_investigation_payload
        from app.services.management_report import build_management_report_aj

        # Pre-validate before final report so section A reflects gate status
        draft_for_gate = {
            "kpi": kpi,
            "meta": {"relatedKpis": related_kpis},
            "managementReport": {},
            "recommendations": recommendations,
            "contribution": contribution,
            "hypotheses": hyps,
            "relatedKpis": related_kpis,
            "fishbone": ctx.shared.get("fishbone"),
        }
        evidence_validation = validate_investigation_payload(draft_for_gate)
        ctx.shared["evidenceValidation"] = evidence_validation
        if not evidence_validation.get("ok"):
            for rec in recommendations:
                rec["evidenceGate"] = "blocked_or_warning"
                rec["consistencyNotes"] = evidence_validation.get("blocking") or []
            recommendations = [
                {
                    **r,
                    "publishAsEvidenceBased": False,
                }
                for r in recommendations
            ]
            ctx.shared["recommendations"] = recommendations

        report = build_management_report_aj(
            ctx.shared,
            kpi=kpi,
            questions=questions,
            agent_results=ctx.agent_results,
            investigation_plan=structured_plan,
        )

        narrative = self.narrative.build(
            kpi=kpi,
            findings=all_findings,
            evidence=all_evidence,
            by_region=contribution.get("region") or [],
            by_department=contribution.get("department") or [],
            meta=overview["meta"],
            use_llm=use_llm,
            extra_context={
                **(deep or {}),
                "hypotheses": hyps,
                "recommendations": ctx.shared.get("recommendations"),
                "evaluation": ctx.shared.get("evaluation"),
                "process": process,
                "statistical": statistical,
                "relatedKpis": related_kpis,
                "investigativeQuestions": questions,
                "managementReport": report.to_dict(),
                "investigationPlan": plan,
                "structuredPlan": structured_plan,
                "caseLevelAssociation": assoc,
            },
        )

        root_status = (report.epistemic_status or {}).get(
            "rootCauseStatus", "insufficient_evidence"
        )

        return {
            "kpi": kpi,
            "meta": {
                **overview["meta"],
                "orchestrator": "ChiefAIAnalyst",
                "investigationPlan": plan,
                "structuredInvestigationPlan": structured_plan,
                "planRationale": self._plan_rationale(kpi, plan),
                "relatedKpis": related_kpis,
                "preferredChart": preferred_chart_for(kpi_id),
                "stages": ["detect", "investigate", "discover", "explain", "recommend", "learn"],
                "governance": {
                    "specialistsQueryDbIndependently": False,
                    "approvedToolsOnly": True,
                    "recommendationsFrom": "improvement+chief",
                },
            },
            "relatedKpis": related_kpis,
            "agentTrace": [r.to_dict() for r in trace],
            "investigativeQuestions": questions,
            "managementReport": report.to_dict(),
            "findings": all_findings,
            "evidence": all_evidence,
            "contribution": contribution,
            "contributionMeasure": ctx.shared.get("contributionMeasure"),
            "caseLevelAssociation": assoc or None,
            "deepDive": deep,
            "process": process,
            "statistical": statistical,
            "hypotheses": hyps,
            "fishbone": ctx.shared.get("fishbone"),
            "recommendations": ctx.shared.get("recommendations") or [],
            "evidenceValidation": evidence_validation,
            "evaluation": ctx.shared.get("evaluation") or {},
            "narrative": narrative,
            "methodsUsed": self._methods_used(trace, deep, process),
            "epistemicStatus": {
                **(report.epistemic_status or {}),
                "rootCauseStatus": root_status,
                "deltaSemantics": {
                    "deltaPercentMeans": "relative_percent_change",
                    "deltaPercentagePointsMeans": "absolute_percentage_point_change",
                },
            },
        }

    @staticmethod
    def _plan_rationale(kpi: dict[str, Any], plan: list[str]) -> str:
        bits = [f"agents={plan}"]
        if kpi.get("missesTarget"):
            bits.append("misses_target")
        if kpi.get("gapToTarget") is not None:
            bits.append(f"gap={kpi.get('gapToTarget')}")
        if kpi.get("deltaPercent") is not None:
            bits.append(f"deltaPercent={kpi.get('deltaPercent')}")
        return "; ".join(bits)

    def _methods_used(
        self,
        trace: list[AgentResult],
        deep: dict[str, Any] | None,
        process: dict[str, Any] | None,
    ) -> list[str]:
        methods = [
            "chief_orchestrator_hierarchical",
            "approved_tools_only",
            "detect_vs_target",
            "investigative_questions",
            "period_comparison",
            "pareto_contribution",
            "discover_related_kpis",
            "hypothesis_generation_no_causation",
            "ishikawa_fishbone_map",
            "related_kpi_root_cause_bones",
            "improvement_proposals_gated",
            "pdca_learn_baseline_post",
        ]
        if any(t.agent_id == "statistical" for t in trace):
            methods.extend(["statistical_changepoint_concentration", "rule_based_anomaly_detection"])
        if deep:
            methods.extend(["d1x_monthly_series", "d1x_subject_reply_drill"])
        if deep and (deep.get("changepoint") or {}).get("detected") is not None:
            methods.append("mean_shift_changepoint")
        if process and process.get("enabled"):
            methods.append("cookieflow_delay_proxy")
        if process and (process.get("caseLevelAssociation") or {}).get("enabled"):
            methods.append("case_level_voice_process_association")
        if any(t.agent_id == "text" and t.status == "stubbed" for t in trace):
            methods.append("text_nlp_stubbed")
        methods.append("management_report_sections_a_j")
        methods.append("structured_investigation_planner")
        return methods
