from __future__ import annotations

from app.agents.base import BaseAgent
from app.agents.types import AgentResult, EvidenceItem, Finding, InvestigationContext
from app.services.fa_format import fa_count, fa_delay_days, fa_number, fa_percent


class ProcessAnalystAgent(BaseAgent):
    """Process Analyst v1 — CookieFlow delay aggregates via approved tools only."""

    agent_id = "process"
    agent_name = "تحلیل‌گر فرایند"
    role = "یافتن تمرکز تأخیر در گردش کار از داده‌های دیده‌بان"

    def run(self, ctx: InvestigationContext) -> AgentResult:
        tools = ctx.tools
        if tools is None:
            return AgentResult(
                agent_id=self.agent_id,
                agent_name=self.agent_name,
                role=self.role,
                status="failed",
                summary="ابزارهای تأییدشده توسط هماهنگ‌کننده تزریق نشده است",
                error="missing_tools",
            )
        try:
            process = tools.process_flow_delays(ctx.filt, top_n=10)
        except Exception as exc:  # noqa: BLE001
            ctx.shared["process"] = {"enabled": False, "error": str(exc)}
            return AgentResult(
                agent_id=self.agent_id,
                agent_name=self.agent_name,
                role=self.role,
                status="failed",
                summary=f"خواندن تأخیر گردش کار ناموفق بود: {exc}",
                findings=[
                    Finding(
                        id="proc-fail",
                        type="limitation",
                        title="خطا در خواندن گردش کار",
                        detail=str(exc),
                        agent=self.agent_id,
                    )
                ],
                evidence=[],
                outputs={"enabled": False},
                error=str(exc),
            )

        case_link: dict | None = None
        kpi_id = str(ctx.kpi_id or (ctx.kpi or {}).get("id") or "")
        if kpi_id == "voice-noise-share":
            try:
                case_link = tools.case_level_process_association(ctx.filt, top_n=8)
                process = {**process, "caseLevelAssociation": case_link}
            except Exception as exc:  # noqa: BLE001
                case_link = {
                    "enabled": False,
                    "error": str(exc),
                    "evidenceStatus": "INSUFFICIENT_EVIDENCE",
                    "causallyValidated": False,
                }
                process = {**process, "caseLevelAssociation": case_link}

        ctx.shared["process"] = process
        if case_link is not None:
            ctx.shared["caseLevelAssociation"] = case_link

        findings: list[Finding] = []
        evidence: list[EvidenceItem] = []

        by_status = process.get("byStatus") or []
        by_dept = process.get("byDepartment") or []
        by_person = process.get("byPerson") or []
        if by_status:
            top = by_status[0]
            findings.append(
                Finding(
                    id="proc-status-delay",
                    type="association",
                    title="مرحله با بیشترین میانگین تأخیر",
                    detail=(
                        f"مرحله «{top['name']}» با میانگین تأخیر حدود {fa_delay_days(top.get('avgDelay'))} "
                        f"و سهم گام‌های دارای تأخیر حدود {fa_percent(top.get('delayedShare'))} "
                        f"در بین {fa_count(top.get('steps'))} گام دیده می‌شود."
                    ),
                    agent=self.agent_id,
                )
            )
        if by_dept:
            top = by_dept[0]
            findings.append(
                Finding(
                    id="proc-dept-delay",
                    type="association",
                    title="واحد با بیشترین میانگین تأخیر",
                    detail=(
                        f"واحد «{top['name']}» با میانگین تأخیر حدود {fa_delay_days(top.get('avgDelay'))} "
                        f"و سهم تأخیر حدود {fa_percent(top.get('delayedShare'))}."
                    ),
                    agent=self.agent_id,
                )
            )
        if by_person:
            top = by_person[0]
            findings.append(
                Finding(
                    id="proc-person-delay",
                    type="association",
                    title="فرد با بیشترین میانگین تأخیر",
                    detail=(
                        f"«{top['name']}» با میانگین تأخیر حدود {fa_delay_days(top.get('avgDelay'))} "
                        f"و سهم تأخیر حدود {fa_percent(top.get('delayedShare'))} "
                        f"در {fa_count(top.get('steps'))} گام."
                    ),
                    agent=self.agent_id,
                )
            )
        if process.get("referralShareOfDelayed") is not None:
            findings.append(
                Finding(
                    id="proc-referral",
                    type="association",
                    title="سهم وضعیت ارجاع از گام‌های دارای تأخیر",
                    detail=(
                        f"وضعیت «ارجاع شد» حدود {fa_percent(process['referralShareOfDelayed'])} "
                        f"از گام‌های دارای تأخیر را تشکیل می‌دهد."
                    ),
                    agent=self.agent_id,
                )
            )

        if case_link and case_link.get("enabled"):
            status = str(case_link.get("evidenceStatus") or "INSUFFICIENT_EVIDENCE")
            diff = case_link.get("delayDifferenceDays")
            voice = case_link.get("voice") or {}
            non = case_link.get("nonVoice") or {}
            findings.append(
                Finding(
                    id="proc-case-assoc",
                    type="association" if status == "ASSOCIATION" else "insufficient_evidence",
                    title="پیوند موردی تأخیر صوت / غیرصوت",
                    detail=(
                        f"میانگین تأخیر صوت ≈ {fa_number(voice.get('avgDelayDays'))} روز "
                        f"({fa_count(voice.get('cases'))} پرونده) در برابر غیرصوت ≈ "
                        f"{fa_number(non.get('avgDelayDays'))} روز "
                        f"({fa_count(non.get('cases'))} پرونده)"
                        + (f" · اختلاف ≈ {fa_number(diff)} روز" if diff is not None else "")
                        + f". وضعیت شواهد: {status}. "
                        + str(case_link.get("interpretation") or "")
                    ),
                    agent=self.agent_id,
                )
            )
            evidence.append(
                EvidenceItem(
                    id="ev-proc-case-assoc",
                    kind="association" if status == "ASSOCIATION" else "insufficient_evidence",
                    claim="مقایسه تأخیر CookieFlow برای SubjectId=357 در برابر سایر شکایات",
                    support=str(case_link.get("caveat") or "association_only"),
                    confidence="medium" if status == "ASSOCIATION" else "low",
                    agent=self.agent_id,
                )
            )

        findings.append(
            Finding(
                id="proc-caveat",
                type="limitation",
                title="محدودیت تفسیر تأخیر",
                detail=process.get("caveat")
                or "میانگین تأخیر گردش کار شاخص تقریبی است و به‌تنهایی علت ریشه‌ای را ثابت نمی‌کند.",
                agent=self.agent_id,
            )
        )
        evidence.append(
            EvidenceItem(
                id="ev-proc-delay",
                kind="association",
                claim="تجمیع تأخیر گردش کار بر اساس وضعیت، واحد و فرد",
                support="داده‌های دیده‌بان — تأخیر مراحل گردش کار",
                confidence="medium" if process.get("mode") == "didban" else "illustrative",
                agent=self.agent_id,
            )
        )

        summary = "تحلیل تأخیرهای گردش کار تکمیل شد."
        if case_link and case_link.get("enabled"):
            summary += (
                f" پیوند موردی صوت/غیرصوت: {case_link.get('evidenceStatus')}."
            )

        return AgentResult(
            agent_id=self.agent_id,
            agent_name=self.agent_name,
            role=self.role,
            status="completed",
            summary=summary,
            findings=findings,
            evidence=evidence,
            outputs=process,
            decisions_made=[
                "use_flow_delay_aggregates",
                *(
                    ["case_level_voice_association"]
                    if case_link and case_link.get("enabled")
                    else []
                ),
            ],
            needs_human_approval=["confirm_delay_field_business_meaning"],
            next_agents_suggested=["root_cause", "improvement"],
        )
