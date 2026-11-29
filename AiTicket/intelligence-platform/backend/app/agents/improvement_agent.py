from __future__ import annotations

from app.agents.base import BaseAgent
from app.agents.types import AgentResult, EvidenceItem, Finding, InvestigationContext
from app.services.fa_format import fa_delay_days, fa_number, fa_percent


class ImprovementAnalystAgent(BaseAgent):
    """Proposes corrective actions from KPI + hypotheses. Human must approve before execution."""

    agent_id = "improvement"
    agent_name = "تحلیل‌گر بهبود"
    role = "پیشنهاد اقدام اصلاحی با مالک و معیار موفقیت قابل اندازه‌گیری"

    def run(self, ctx: InvestigationContext) -> AgentResult:
        kpi = ctx.kpi
        hypotheses = ctx.shared.get("hypotheses") or []
        deep = ctx.shared.get("deepDive") or {}
        recommendations: list[dict] = []

        recommendations.append(
            {
                "id": "rec-measure-d1x",
                "title": f"پایش مستمر «{kpi.get('label')}» با مسئول مشخص در ستاد ملی",
                "rationale": "بدون مسئول مشخص و هدف رسمی، چرخه بهبود کامل نمی‌شود.",
                "ownerHint": "ستاد ملی / واحد کیفیت پاسخ‌گویی",
                "successMetric": kpi.get("id"),
                "expectedImpact": "شفافیت انحراف‌ها و پاسخ‌گویی دوره‌ای مدیران",
                "priority": "P1",
            }
        )

        if any(h.get("id") == "h-voice-noise" for h in hypotheses):
            recommendations.append(
                {
                    "id": "rec-deflect-voice",
                    "title": "جداسازی و هدایت پیام‌های صوتی غیرقابل پیگیری",
                    "rationale": "کاهش نویز ورودی و جلوگیری از تحریف نرخ پاسخ شکایات قابل‌پیگیری",
                    "ownerHint": "مرکز پیام / ورودی",
                    "successMetric": "voice-noise-share",
                    "expectedImpact": "کاهش نویز ورودی و خواناتر شدن نرخ پاسخ",
                    "priority": "P0",
                }
            )

        worst = deep.get("worstSubjectsByReplyRate") or []
        if worst:
            top = worst[0]
            recommendations.append(
                {
                    "id": "rec-answer-pack",
                    "title": f"تهیه بسته پاسخ استاندارد برای «{top['name']}»",
                    "rationale": (
                        f"نرخ پاسخ فعلی حدود {fa_percent(top.get('value'))} "
                        f"روی {fa_number(top.get('eligible'), 0)} پرونده واجد شرایط"
                    ),
                    "ownerHint": "کارشناس موضوعی مربوط",
                    "successMetric": "d1-complaint-ex-voice",
                    "expectedImpact": "افزایش نرخ پاسخ همان موضوع در دوره بعد",
                    "priority": "P0",
                }
            )

        org_hyps = [
            h
            for h in hypotheses
            if h.get("category") == "org-unit" or str(h.get("id") or "").startswith("h-org-unit-")
        ]
        if org_hyps:
            top_name = org_hyps[0].get("departmentName") or "واحد پرتکرار"
            recommendations.append(
                {
                    "id": "rec-routing-review",
                    "title": f"بازبینی مسیریابی و ظرفیت واحد «{top_name}»",
                    "rationale": "این واحد در تأخیر یا سهم شکایت برجسته است",
                    "ownerHint": "اداره کل مربوط",
                    "successMetric": kpi.get("id"),
                    "expectedImpact": "کاهش انباشت کار و افزایش پاسخ‌دهی",
                    "priority": "P1",
                }
            )

        process = ctx.shared.get("process") or {}
        by_status = process.get("byStatus") or []
        if by_status:
            top = by_status[0]
            recommendations.append(
                {
                    "id": "rec-stage-delay",
                    "title": f"بررسی و رفع تأخیر مرحله «{top['name']}»",
                    "rationale": (
                        f"بالاترین میانگین تأخیر حدود {fa_delay_days(top.get('avgDelay'))} "
                        f"و سهم گام‌های دارای تأخیر حدود {fa_percent(top.get('delayedShare'))}"
                    ),
                    "ownerHint": "مسئول فرآیند مربوط",
                    "successMetric": kpi.get("id"),
                    "expectedImpact": "کاهش تأخیر مرحله و بهبود به‌موقع بودن پاسخ",
                    "priority": "P0",
                }
            )
        if process.get("referralShareOfDelayed") and float(process["referralShareOfDelayed"]) >= 15:
            recommendations.append(
                {
                    "id": "rec-referral-bottleneck",
                    "title": "بازبینی صف ارجاع",
                    "rationale": (
                        f"حدود {fa_percent(process['referralShareOfDelayed'])} "
                        f"از گام‌های دارای تأخیر مربوط به ارجاع است"
                    ),
                    "ownerHint": "پشتیبانی عملیاتی",
                    "successMetric": kpi.get("id"),
                    "expectedImpact": "کاهش انتظار بین ارجاع و رسیدگی",
                    "priority": "P0",
                }
            )

        if kpi.get("missesTarget"):
            recommendations.insert(
                0,
                {
                    "id": "rec-close-target-gap",
                    "title": f"بستن فاصله با هدف (فاصله حدود {fa_number(kpi.get('gapToTarget'))})",
                    "rationale": (
                        f"مقدار {fa_number(kpi.get('value'))} در برابر هدف "
                        f"{fa_number((kpi.get('target') or {}).get('targetValue'))}"
                    ),
                    "ownerHint": "ستاد ملی",
                    "successMetric": kpi.get("id"),
                    "expectedImpact": "حرکت شاخص به سمت هدف ثبت‌شده",
                    "priority": "P0",
                },
            )

        findings = [
            Finding(
                id=f"imp-{r['id']}",
                type="recommendation",
                title=r["title"],
                detail=(
                    f"{r['rationale']} · معیار موفقیت: {r['successMetric']} · "
                    f"اثر مورد انتظار: {r['expectedImpact']}"
                ),
                agent=self.agent_id,
            )
            for r in recommendations
        ]
        evidence = [
            EvidenceItem(
                id="ev-imp-source",
                kind="recommendation",
                claim=f"{len(recommendations)} اقدام پیشنهادی بر اساس شواهد و فرضیه‌ها",
                support="تحلیل‌گر بهبود — بدون اجرای خودکار",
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
            decisions_made=["propose_only_no_execution"],
            needs_human_approval=["approve_actions", "assign_owners_deadlines"],
            next_agents_suggested=["evaluation"],
        )
