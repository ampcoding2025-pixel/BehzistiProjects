from __future__ import annotations

from app.agents.base import BaseAgent
from app.agents.types import AgentResult, EvidenceItem, Finding, InvestigationContext
from app.services.fa_format import fa_delay_days, fa_number, fa_percent


class ImprovementAnalystAgent(BaseAgent):
    """Proposes corrective actions from verified findings. Human must approve before execution."""

    agent_id = "improvement"
    agent_name = "تحلیل‌گر بهبود"
    role = "پیشنهاد اقدام اصلاحی با مالک، سازوکار، و معیار موفقیت قابل اندازه‌گیری"

    def run(self, ctx: InvestigationContext) -> AgentResult:
        kpi = ctx.kpi
        hypotheses = ctx.shared.get("hypotheses") or []
        deep = ctx.shared.get("deepDive") or {}
        contribution = ctx.shared.get("contribution") or {}
        measure = ctx.shared.get("contributionMeasure") or "volume_share"
        process = ctx.shared.get("process") or {}
        recommendations: list[dict] = []

        def add(
            *,
            rid: str,
            title: str,
            rationale: str,
            owner: str,
            success_metric: str,
            expected_impact: str,
            impact_method: str,
            action_type: str,
            priority: str,
            linked_findings: list[str],
            linked_hypotheses: list[str],
            mechanism: str,
            deadline_hint: str = "یک دوره گزارش‌گیری",
        ) -> None:
            recommendations.append(
                {
                    "id": rid,
                    "title": title,
                    "rationale": rationale,
                    "mechanism": mechanism,
                    "ownerHint": owner,
                    "successMetric": success_metric,
                    "expectedImpact": expected_impact,
                    "expectedImpactMethod": impact_method,
                    "actionType": action_type,
                    "priority": priority,
                    "linkedFindingIds": linked_findings,
                    "linkedHypothesisIds": linked_hypotheses,
                    "baselineValue": kpi.get("value"),
                    "targetHint": (kpi.get("target") or {}).get("targetValue"),
                    "deadlineHint": deadline_hint,
                    "requiresHumanApproval": True,
                }
            )

        # Diagnostic monitoring — never claim it closes the gap alone
        add(
            rid="rec-diagnostic-dashboard",
            title=f"راه‌اندازی پایش تشخیصی «{kpi.get('label')}» با صورت/مخرج و سهم استان‌ها",
            rationale="پایش بدون تفکیک صورت و مخرج و نرخ بخشی، انحراف را قابل اقدام نمی‌کند.",
            owner="ستاد ملی / واحد کیفیت",
            success_metric=str(kpi.get("id")),
            expected_impact="افزایش شفافیت تشخیصی؛ به‌تنهایی فاصله هدف را نمی‌بندد",
            impact_method="qualitative_diagnostic_only",
            action_type="monitoring",
            priority="P1",
            linked_findings=["kpi-detect-target", "kpi-delta"],
            linked_hypotheses=[],
            mechanism="انتشار ماهانه observation (صورت، مخرج، نرخ، کشش انحراف استان/واحد)",
        )

        if any(h.get("id") == "h-voice-noise" for h in hypotheses) or kpi.get("id") == "voice-noise-share":
            add(
                rid="rec-deflect-voice",
                title="جداسازی و هدایت پیام‌های صوتی غیرقابل پیگیری در ورودی",
                rationale=(
                    f"نرخ ملی فعلی {fa_number(kpi.get('value'))}٪ در برابر هدف "
                    f"{fa_number((kpi.get('target') or {}).get('targetValue'))}٪ است؛ "
                    "کاهش صورت (SubjectId=357) مستقیم نرخ N1 را بهبود می‌دهد."
                ),
                owner="مرکز پیام / ورودی ملی",
                success_metric="voice-noise-share",
                expected_impact=(
                    "کاهش صورت پیام صوتی غیرقابل پیگیری؛ اثر کمی وابسته به سهم Subject 357 در هر استان است"
                ),
                impact_method="numerator_reduction_on_rate_kpi",
                action_type="corrective",
                priority="P0",
                linked_findings=["kpi-detect-target"],
                linked_hypotheses=["h-voice-noise"],
                mechanism=(
                    "تفکیک کانال صوتی غیرقابل پیگیری، جلوگیری از ثبت به‌عنوان شکایت قابل‌پیگیری، "
                    "و گزارش جداگانه به ستاد"
                ),
            )

        # Rate contribution → org/geo actions only when measureType is kpi_rate
        rate_depts = [
            r for r in (contribution.get("department") or []) if r.get("measureType") == "kpi_rate"
        ]
        rate_regions = [
            r for r in (contribution.get("region") or []) if r.get("measureType") == "kpi_rate"
        ]
        if rate_depts:
            top = rate_depts[0]
            add(
                rid="rec-rate-unit-focus",
                title=f"مداخله تشخیصی در واحد «{top.get('name')}» بر اساس کشش انحراف نرخ",
                rationale=(
                    f"نرخ ≈ {fa_percent(top.get('rate_percent'))} · "
                    f"کشش نسبت به هدف ≈ {fa_number(top.get('deviationPullVsTargetPp'))} واحد درصدی · "
                    f"نمونه مخرج {fa_number(top.get('denominator'), 0)}"
                ),
                owner=str(top.get("name") or "اداره کل مربوط"),
                success_metric=str(kpi.get("id")),
                expected_impact="کاهش کشش انحراف این واحد؛ انتقال خودکار به هدف ملی تضمین نمی‌شود",
                impact_method="segment_deviation_pull_reduction",
                action_type="diagnostic",
                priority="P0",
                linked_findings=["kpi-dept"],
                linked_hypotheses=[
                    h.get("id")
                    for h in hypotheses
                    if h.get("departmentName") == top.get("name")
                ][:1],
                mechanism="تحلیل صورت/مخرج همان واحد، علت‌یابی ثبت Subject 357، و برنامه کاهش صورت",
            )
        elif measure == "volume_share":
            # Do NOT recommend routing review as if it explains a rate KPI
            pass
        else:
            org_hyps = [
                h
                for h in hypotheses
                if h.get("category") == "org-unit" or str(h.get("id") or "").startswith("h-org-unit-")
            ]
            if org_hyps and kpi.get("id") != "voice-noise-share":
                top_name = org_hyps[0].get("departmentName") or "واحد پرتکرار"
                add(
                    rid="rec-routing-review",
                    title=f"بازبینی مسیریابی و ظرفیت واحد «{top_name}»",
                    rationale="این واحد در تأخیر یا سهم حجمی برجسته است (فرضیه؛ نه علت تأییدشده).",
                    owner="اداره کل مربوط",
                    success_metric=str(kpi.get("id")),
                    expected_impact="کاهش انباشت کار در صورت تأیید فرضیه ظرفیت/مسیریابی",
                    impact_method="qualitative_hypothesis_dependent",
                    action_type="diagnostic",
                    priority="P1",
                    linked_findings=["kpi-dept"],
                    linked_hypotheses=[org_hyps[0].get("id")],
                    mechanism="بررسی کارتابل، سن پرونده، و قواعد ارجاع همان واحد",
                )

        if rate_regions:
            top = rate_regions[0]
            add(
                rid="rec-rate-province-focus",
                title=f"اولویت‌بندی تشخیصی استان «{top.get('name')}» بر اساس کشش انحراف نرخ",
                rationale=(
                    f"نرخ بخشی ≈ {fa_percent(top.get('rate_percent'))} · "
                    f"کشش ≈ {fa_number(top.get('deviationPullVsTargetPp'))} واحد درصدی · "
                    f"سهم حجمی مخرج ≈ {fa_percent(top.get('volume_share_percent'))}"
                ),
                owner=f"مدیرکل استان {top.get('name')}",
                success_metric=str(kpi.get("id")),
                expected_impact="کاهش سهم این استان از انحراف ملی در صورت کاهش نرخ بخشی",
                impact_method="segment_deviation_pull_reduction",
                action_type="diagnostic",
                priority="P0",
                linked_findings=["kpi-region"],
                linked_hypotheses=[f"h-geo-1"],
                mechanism="ممیزی ثبت پیام صوتی غیرقابل پیگیری و مقایسه با استان‌های هم‌تراز",
            )

        worst = deep.get("worstSubjectsByReplyRate") or []
        if worst and kpi.get("id") in {"d1-complaint", "d1-complaint-ex-voice"}:
            top = worst[0]
            add(
                rid="rec-answer-pack",
                title=f"تهیه بسته پاسخ استاندارد برای «{top['name']}»",
                rationale=(
                    f"نرخ پاسخ فعلی حدود {fa_percent(top.get('value'))} "
                    f"روی {fa_number(top.get('eligible'), 0)} پرونده واجد شرایط"
                ),
                owner="کارشناس موضوعی مربوط",
                success_metric="d1-complaint-ex-voice",
                expected_impact="افزایش نرخ پاسخ همان موضوع در دوره بعد (وابسته به پوشش بسته)",
                impact_method="subject_reply_rate_lift",
                action_type="corrective",
                priority="P0",
                linked_findings=[],
                linked_hypotheses=[f"h-subject-reply-gap-1"],
                mechanism="بسته پاسخ + انتساب کارشناس + پایش نرخ پاسخ موضوع",
            )

        by_status = process.get("byStatus") or []
        # Process delays are only actionable for the primary KPI when a link exists.
        # For voice-noise-share, delays are insufficient evidence unless case-level link is proven.
        if by_status and kpi.get("id") != "voice-noise-share":
            top = by_status[0]
            add(
                rid="rec-stage-delay",
                title=(
                    f"تحلیل موارد با انتظار بیش از آستانه در مرحله «{top['name']}» "
                    "و تعریف قاعده تشدید"
                ),
                rationale=(
                    f"میانگین تأخیر حدود {fa_delay_days(top.get('avgDelay'))} · "
                    f"سهم گام‌های دارای تأخیر حدود {fa_percent(top.get('delayedShare'))}"
                ),
                owner="مسئول فرآیند مربوط",
                success_metric=str(kpi.get("id")),
                expected_impact="کاهش میانه و صدک ۹۰ انتظار مرحله؛ اثر روی KPI وابسته به پیوند موردی است",
                impact_method="stage_waiting_time_reduction",
                action_type="corrective",
                priority="P0",
                linked_findings=["proc-status-delay"] if False else [],
                linked_hypotheses=["h-process-delay-1"],
                mechanism="دسته‌بندی علت تأخیر، مالک فرآیند، و escalation برای موارد معوق",
            )
        elif by_status and kpi.get("id") == "voice-noise-share":
            case_link = ctx.shared.get("caseLevelAssociation") or process.get(
                "caseLevelAssociation"
            ) or {}
            estatus = str(case_link.get("evidenceStatus") or "INSUFFICIENT_EVIDENCE")
            if estatus == "ASSOCIATION":
                add(
                    rid="rec-process-assoc-followup",
                    title="پیگیری تشخیصی اختلاف تأخیر صوت در برابر غیرصوت (association تأییدشده)",
                    rationale=(
                        f"اختلاف تأخیر ≈ {fa_number(case_link.get('delayDifferenceDays'))} روز · "
                        f"وضعیت شواهد: ASSOCIATION · علّیت تأیید نشده"
                    ),
                    owner="تحلیل داده / فرآیند",
                    success_metric="voice-noise-share",
                    expected_impact=(
                        "توضیح عملیاتی اختلاف تأخیر؛ کاهش N1 تضمین نمی‌شود مگر علت ثبت صوت رفع شود"
                    ),
                    impact_method="case_level_association_followup",
                    action_type="diagnostic",
                    priority="P1",
                    linked_findings=["proc-case-assoc"],
                    linked_hypotheses=["h-process-delay-unlinked"],
                    mechanism=(
                        "کنترل مخدوش‌گر استان/موضوع، نمونه‌گیری متوازن، و بررسی وضعیت‌های پرتأخیر صوت"
                    ),
                )
            else:
                add(
                    rid="rec-process-link-study",
                    title="مطالعه پیوند موردی تأخیر گردش‌کار با ثبت پیام صوتی غیرقابل پیگیری",
                    rationale=(
                        "تأخیرهای مشاهده‌شده روی کل شکایات است و به‌تنهایی علت N1 را ثابت نمی‌کند؛ "
                        f"وضعیت شواهد فعلی: {estatus}."
                    ),
                    owner="تحلیل داده / فرآیند",
                    success_metric="voice-noise-share",
                    expected_impact="تعیین می‌کند آیا تأخیر مرحله با احتمال Subject 357 مرتبط است یا خیر",
                    impact_method="case_level_association_study",
                    action_type="diagnostic",
                    priority="P1",
                    linked_findings=["proc-case-assoc"] if case_link else [],
                    linked_hypotheses=["h-process-delay-unlinked"],
                    mechanism="نمونه پرونده‌های Subject 357 در برابر کنترل هم‌زمان از نظر استان/موضوع/مرحله",
                )

        # Never emit "close the gap" as a standalone actionable recommendation.
        if kpi.get("missesTarget"):
            add(
                rid="rec-target-governance",
                title="ثبت برنامه PDCA با هدف کمی و معیار موفقیت برای بستن فاصله هدف",
                rationale=(
                    f"فاصله فعلی حدود {fa_number(kpi.get('gapToTarget'))} واحد "
                    f"(مقدار {fa_number(kpi.get('value'))} در برابر هدف "
                    f"{fa_number((kpi.get('target') or {}).get('targetValue'))})"
                ),
                owner="ستاد ملی",
                success_metric=str(kpi.get("id")),
                expected_impact="چارچوب اندازه‌گیری اثر مداخلات؛ خودِ ثبت برنامه فاصله را نمی‌بندد",
                impact_method="pdca_governance_only",
                action_type="strategic",
                priority="P1",
                linked_findings=["kpi-detect-target"],
                linked_hypotheses=[],
                mechanism="Plan با baseline/target، Do مداخلات تأییدشده، Check روی صورت/مخرج، Act اصلاح",
            )

        findings = [
            Finding(
                id=f"imp-{r['id']}",
                type="recommendation",
                title=r["title"],
                detail=(
                    f"[{r['actionType']}] {r['rationale']} · سازوکار: {r.get('mechanism')} · "
                    f"معیار: {r['successMetric']} · اثر: {r['expectedImpact']} "
                    f"(روش برآورد: {r['expectedImpactMethod']})"
                ),
                agent=self.agent_id,
            )
            for r in recommendations
        ]
        evidence = [
            EvidenceItem(
                id="ev-imp-source",
                kind="recommendation",
                claim=f"{len(recommendations)} اقدام پیشنهادی با نوع اقدام و پیوند شواهد",
                support="تحلیل‌گر بهبود — بدون اجرای خودکار؛ نیازمند تأیید انسانی",
                confidence="medium",
                agent=self.agent_id,
            )
        ]
        ctx.shared["recommendations"] = recommendations
        return AgentResult(
            agent_id=self.agent_id,
            agent_name=self.agent_name,
            role=self.role,
            status="completed",
            summary=f"{len(recommendations)} اقدام پیشنهادی — نیازمند تأیید انسانی.",
            findings=findings,
            evidence=evidence,
            outputs={"recommendations": recommendations},
            decisions_made=["propose_only_no_execution", "gate_rate_vs_volume_actions"],
            needs_human_approval=["approve_actions", "assign_owners_deadlines"],
            next_agents_suggested=["evaluation"],
        )
