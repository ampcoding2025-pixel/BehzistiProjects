from __future__ import annotations

from app.agents.base import BaseAgent
from app.agents.types import AgentResult, EvidenceItem, Finding, InvestigationContext


class KpiAnalystAgent(BaseAgent):
    """KPI Performance Analyst — quantify deviations & contribution via approved tools only."""

    agent_id = "kpi"
    agent_name = "KPI Performance Analyst"
    role = "Monitor KPIs vs targets/history; quantify deviations; Pareto contribution"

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

        filt = ctx.filt
        kpi = dict(ctx.kpi)
        target_row = tools.get_target(ctx.kpi_id)
        target_payload = None
        if target_row:
            target_payload = {
                "targetValue": target_row["target_value"],
                "unit": target_row["unit"],
                "higherIsBetter": bool(target_row["higher_is_better"]),
                "source": target_row["source"],
                "notes": target_row.get("notes"),
            }
            kpi["target"] = target_payload
            if kpi.get("value") is not None:
                gap = float(kpi["value"]) - float(target_payload["targetValue"])
                kpi["gapToTarget"] = round(gap, 2)
                hib = target_payload["higherIsBetter"]
                kpi["missesTarget"] = gap < 0 if hib else gap > 0
            ctx.kpi = kpi

        overview_kpis = list((ctx.overview or {}).get("kpis") or [])
        related = tools.discover_related_kpis(ctx.kpi_id, overview_kpis, max_related=6)
        ctx.shared["relatedKpis"] = related

        by_region = tools.contribution(filt, "region", subject_class_id=1)
        by_department = tools.contribution(filt, "department", subject_class_id=1)
        by_subject = tools.contribution(filt, "subject", subject_class_id=1)

        from app.semantic.kpi_registry import get_kpi_def

        deep = None
        kpi_def = get_kpi_def(ctx.kpi_id) or {}
        if kpi_def.get("deepDive") == "d1x" or ctx.kpi_id == "d1-complaint-ex-voice":
            series = [p for p in tools.d1x_monthly_series(filt, months=12) if p.get("value") is not None]
            subject_drill = tools.d1x_subject_drill(filt, top_n=12)
            worst = sorted(
                [s for s in subject_drill if not s.get("isVoiceNoise") and (s.get("eligible") or 0) >= 20],
                key=lambda s: (s.get("value") is None, s.get("value") if s.get("value") is not None else 999),
            )[:5]
            best = sorted(
                [s for s in subject_drill if not s.get("isVoiceNoise") and (s.get("eligible") or 0) >= 20],
                key=lambda s: -(s.get("value") or 0),
            )[:5]
            voice = next((s for s in subject_drill if s.get("isVoiceNoise")), None)
            deep = {
                "kpiFocus": ctx.kpi_id,
                "series": series,
                "subjectDrill": subject_drill,
                "worstSubjectsByReplyRate": worst,
                "bestSubjectsByReplyRate": best,
                "voiceNoiseContrast": voice,
                "semantic": {
                    "code": kpi_def.get("code"),
                    "formula": kpi_def.get("formula"),
                },
            }

        findings: list[Finding] = []
        evidence: list[EvidenceItem] = []

        siblings = [r for r in related if not r.get("isPrimary")]
        if siblings:
            names = "، ".join(f"«{r.get('label')}»" for r in siblings[:4])
            findings.append(
                Finding(
                    id="kpi-related-discover",
                    type="observation",
                    title="کشف شاخص‌های مرتبط برای ریشه‌یابی",
                    detail=(
                        f"عامل KPI، {len(siblings)} شاخص مرتبط با «{kpi.get('label')}» پیدا کرد: {names}. "
                        "این شاخص‌ها برای تشخیص علت ریشه‌ای در کنار نمودارهای متمرکز بررسی می‌شوند."
                    ),
                    agent=self.agent_id,
                )
            )
            evidence.append(
                EvidenceItem(
                    id="ev-related-kpis",
                    kind="observation",
                    claim=f"related={','.join(r['id'] for r in siblings)}",
                    support="Approved tool discover_related_kpis (registry family + diagnostic edges + co-signals)",
                    confidence="high",
                    agent=self.agent_id,
                )
            )
            for sib in siblings:
                if sib.get("missesTarget") or (
                    isinstance(sib.get("deltaPercent"), (int, float)) and abs(float(sib["deltaPercent"])) >= 5
                ):
                    reasons = "؛ ".join(sib.get("whyRelated") or []) or "ارتباط معنایی"
                    findings.append(
                        Finding(
                            id=f"kpi-related-signal-{sib['id']}",
                            type="association",
                            title=f"سیگنال مرتبط: {sib.get('label')}",
                            detail=(
                                f"مقدار={sib.get('value')} · فاصله از هدف={sib.get('gapToTarget')} · "
                                f"تغییر={sib.get('deltaPercent')}٪ · دلیل ارتباط: {reasons}"
                            ),
                            agent=self.agent_id,
                        )
                    )

        if target_payload and kpi.get("value") is not None:
            findings.append(
                Finding(
                    id="kpi-detect-target",
                    type="observation",
                    title="Detect: فاصله با هدف",
                    detail=(
                        f"مقدار {kpi['value']} در برابر هدف {target_payload['targetValue']} "
                        f"(gap={kpi.get('gapToTarget')}"
                        + (" — زیر از هدف" if kpi.get("missesTarget") else " — در محدوده مطلوب‌تر")
                        + f"؛ منبع: {target_payload['source']})"
                    ),
                    agent=self.agent_id,
                )
            )
            evidence.append(
                EvidenceItem(
                    id="ev-target",
                    kind="observation",
                    claim=f"target={target_payload['targetValue']} actual={kpi['value']} gap={kpi.get('gapToTarget')}",
                    support="Approved tool get_target + Didban aggregate",
                    confidence="high" if tools.source == "didban" else "illustrative",
                    agent=self.agent_id,
                )
            )
        else:
            findings.append(
                Finding(
                    id="kpi-detect-no-target",
                    type="limitation",
                    title="Detect: هدف رسمی ثبت نشده",
                    detail="برای این KPI در app DB هدف نیست — فقط مقایسه با دوره قبل انجام شد.",
                    agent=self.agent_id,
                )
            )

        delta = kpi.get("deltaPercent")
        direction = "بهبود" if (delta or 0) > 0 else "افت" if (delta or 0) < 0 else "ثبات"
        findings.append(
            Finding(
                id="kpi-delta",
                type="observation",
                title="تغییر نسبت به دوره قبل",
                detail=(
                    f"«{kpi.get('label')}» = {kpi.get('value')}"
                    + (f" · تغییر دوره‌ای ≈ {abs(delta):.1f}٪ ({direction})" if delta is not None else "")
                ),
                agent=self.agent_id,
            )
        )

        if by_region:
            top = by_region[0]
            findings.append(
                Finding(
                    id="kpi-region",
                    type="association",
                    title="سهم استانی غالب",
                    detail=f"«{top['name']}» ≈ {top['share_percent']}٪ (تعداد {top['value']})",
                    agent=self.agent_id,
                )
            )
        if by_department:
            top = by_department[0]
            findings.append(
                Finding(
                    id="kpi-dept",
                    type="association",
                    title="سهم واحد غالب",
                    detail=f"«{top['name']}» ≈ {top['share_percent']}٪ (تعداد {top['value']})",
                    agent=self.agent_id,
                )
            )

        ctx.shared["contribution"] = {
            "region": by_region,
            "department": by_department,
            "subject": by_subject,
        }
        ctx.shared["deepDive"] = deep
        ctx.shared["volume"] = (ctx.overview or {}).get("volume")
        ctx.shared["target"] = target_payload

        return AgentResult(
            agent_id=self.agent_id,
            agent_name=self.agent_name,
            role=self.role,
            status="completed",
            summary=f"کمی‌سازی انحراف «{kpi.get('label')}» و سهم واحدها تکمیل شد.",
            findings=findings,
            evidence=evidence,
            outputs={
                "kpi": kpi,
                "target": target_payload,
                "contribution": ctx.shared["contribution"],
                "deepDive": deep,
                "relatedKpis": related,
            },
            decisions_made=[
                "discover_related_kpis_for_root_cause",
                "compare_vs_target_and_prior",
                "pareto_segments",
            ],
            needs_human_approval=["confirm_or_override_kpi_targets"],
            next_agents_suggested=["root_cause"],
        )
