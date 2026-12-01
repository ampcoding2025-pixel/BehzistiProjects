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

        from app.semantic.kpi_registry import get_kpi_def
        from app.services.kpi_math import trend_worsening

        kpi_def = get_kpi_def(ctx.kpi_id) or {}
        target_rate = None
        if target_payload and target_payload.get("targetValue") is not None:
            target_rate = float(target_payload["targetValue"])
        elif kpi_def.get("defaultTarget") is not None:
            target_rate = float(kpi_def["defaultTarget"])

        # Rate KPIs need rate contribution; volume Pareto alone is insufficient.
        if ctx.kpi_id == "voice-noise-share":
            by_region = tools.voice_noise_contribution(
                filt, "region", target_rate_pct=target_rate or 15.0
            )
            by_department = tools.voice_noise_contribution(
                filt, "department", target_rate_pct=target_rate or 15.0
            )
            by_subject = tools.contribution(filt, "subject", subject_class_id=1)
            ctx.shared["contributionMeasure"] = "kpi_rate"
        else:
            by_region = tools.contribution(filt, "region", subject_class_id=1)
            by_department = tools.contribution(filt, "department", subject_class_id=1)
            by_subject = tools.contribution(filt, "subject", subject_class_id=1)
            ctx.shared["contributionMeasure"] = "volume_share"

        deep = None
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

        delta_rel = kpi.get("deltaRelativePercent")
        if delta_rel is None:
            delta_rel = kpi.get("deltaPercent")
        delta_pp = kpi.get("deltaPercentagePoints")
        hib = kpi.get("higherIsBetter")
        if hib is None:
            hib = kpi_def.get("higherIsBetter")
        worsen = trend_worsening(delta_rel, higher_is_better=hib, kind="relative_percent")
        if worsen is True:
            direction = "بدتر شدن"
        elif worsen is False:
            direction = "بهبود"
        else:
            direction = "ثبات" if (delta_rel or 0) == 0 else "تغییر"

        delta_bits = []
        if delta_pp is not None and kpi.get("unit") == "percent":
            delta_bits.append(f"تغییر مطلق ≈ {delta_pp:+.1f} واحد درصدی (percentage points)")
        if delta_rel is not None:
            delta_bits.append(f"تغییر نسبی ≈ {delta_rel:+.1f}٪ نسبت به دوره قبل ({direction})")
        if kpi.get("priorValue") is not None:
            delta_bits.append(f"مقدار دوره قبل = {kpi.get('priorValue')}")
        findings.append(
            Finding(
                id="kpi-delta",
                type="observation",
                title="تغییر نسبت به دوره قبل (تفکیک نسبی / واحد درصدی)",
                detail=(
                    f"«{kpi.get('label')}» = {kpi.get('value')}"
                    + ((" · " + " · ".join(delta_bits)) if delta_bits else " · مقدار دوره قبل در دسترس نیست")
                ),
                agent=self.agent_id,
            )
        )

        if by_region:
            top = by_region[0]
            if top.get("measureType") == "kpi_rate":
                findings.append(
                    Finding(
                        id="kpi-region",
                        type="analytical_finding",
                        title="استان با بیشترین کشش انحراف نرخ",
                        detail=(
                            f"«{top['name']}» نرخ ≈ {top.get('rate_percent')}٪ "
                            f"(صورت {top.get('numerator')} / مخرج {top.get('denominator')}) · "
                            f"سهم حجمی مخرج ≈ {top.get('volume_share_percent')}٪ · "
                            f"کشش نسبت به هدف ≈ {top.get('deviationPullVsTargetPp')} واحد درصدی"
                        ),
                        agent=self.agent_id,
                    )
                )
            else:
                findings.append(
                    Finding(
                        id="kpi-region",
                        type="association",
                        title="تمرکز حجمی شکایت (نه لزوماً نرخ KPI)",
                        detail=(
                            f"«{top['name']}» ≈ {top['share_percent']}٪ از حجم شکایت "
                            f"(تعداد {top['value']}). این سهم حجمی به‌تنهایی عملکرد نرخ KPI را ثابت نمی‌کند."
                        ),
                        agent=self.agent_id,
                    )
                )
        if by_department:
            top = by_department[0]
            if top.get("measureType") == "kpi_rate":
                findings.append(
                    Finding(
                        id="kpi-dept",
                        type="analytical_finding",
                        title="واحد با بیشترین کشش انحراف نرخ",
                        detail=(
                            f"«{top['name']}» نرخ ≈ {top.get('rate_percent')}٪ · "
                            f"کشش نسبت به هدف ≈ {top.get('deviationPullVsTargetPp')} واحد درصدی · "
                            f"نمونه {top.get('denominator')}"
                        ),
                        agent=self.agent_id,
                    )
                )
            else:
                findings.append(
                    Finding(
                        id="kpi-dept",
                        type="association",
                        title="تمرکز حجمی واحد (نه لزوماً نرخ KPI)",
                        detail=(
                            f"«{top['name']}» ≈ {top['share_percent']}٪ از حجم شکایت "
                            f"(تعداد {top['value']})."
                        ),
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
