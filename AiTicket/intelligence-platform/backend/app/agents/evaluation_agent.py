from __future__ import annotations

from app.agents.base import BaseAgent
from app.agents.types import AgentResult, EvidenceItem, Finding, InvestigationContext
from app.db.app_db import AppRepository


class EvaluationAnalystAgent(BaseAgent):
    """Learn stage: compare baseline vs post KPI on completed actions."""

    agent_id = "evaluation"
    agent_name = "Evaluation Analyst"
    role = "Measure whether approved actions improved the KPI"

    def __init__(self, app_repo: AppRepository):
        self.app_repo = app_repo

    def run(self, ctx: InvestigationContext) -> AgentResult:
        tools = ctx.tools
        if tools is not None:
            actions = tools.list_actions(ctx.kpi_id)
            plans = tools.list_plans(ctx.kpi_id)
        else:
            actions = self.app_repo.list_actions(ctx.kpi_id)
            plans = self.app_repo.list_plans(ctx.kpi_id)
        done = [a for a in actions if str(a.get("status") or "").lower() in {"done", "completed", "closed", "verified"}]
        openish = [
            a
            for a in actions
            if str(a.get("status") or "").lower() in {"proposed", "draft", "open", "in_progress"}
        ]

        findings: list[Finding] = []
        measurable = [
            a
            for a in done
            if a.get("baseline_value") is not None and a.get("post_value") is not None
        ]
        target = (ctx.kpi or {}).get("target") or ctx.shared.get("target") or {}
        hib = bool(target.get("higherIsBetter", True)) if target else True

        improved = []
        worsened = []
        for a in measurable:
            delta = float(a["post_value"]) - float(a["baseline_value"])
            a_view = {
                "id": a["id"],
                "title": a["title"],
                "baseline": a["baseline_value"],
                "post": a["post_value"],
                "delta": round(delta, 3),
                "improved": delta > 0 if hib else delta < 0,
            }
            if a_view["improved"]:
                improved.append(a_view)
            else:
                worsened.append(a_view)

        learn_status = "no_prior_actions"
        if not actions and not plans:
            status = "insufficient_data"
            summary = "هیچ اقدام قبلی برای ارزیابی وجود ندارد."
            actions_worked = (
                "یادگیری PDCA قابل ادعا نیست — هنوز اقدامی با baseline/post ثبت نشده است."
            )
            learn_status = "no_prior_actions"
            findings.append(
                Finding(
                    id="eval-none",
                    type="limitation",
                    title="اقدام قبلی ثبت نشده",
                    detail="برای Learn loop ابتدا Act را با baseline ذخیره و سپس complete کنید.",
                    agent=self.agent_id,
                )
            )
        elif not done:
            status = "insufficient_data"
            summary = f"{len(actions)} اقدام ثبت شده اما هیچ‌کدام done نیستند."
            actions_worked = (
                "یادگیری PDCA هنوز ممکن نیست — اقدام تکمیل‌شده با اندازه‌گیری پس از اجرا وجود ندارد."
            )
            learn_status = "actions_in_progress"
            findings.append(
                Finding(
                    id="eval-pending",
                    type="observation",
                    title="اقدامات در جریان",
                    detail=f"باز: {len(openish)} · تکمیل‌شده: 0",
                    agent=self.agent_id,
                )
            )
        elif not measurable:
            status = "insufficient_data"
            summary = f"{len(done)} اقدام done است اما baseline/post کامل نیست."
            actions_worked = (
                "اقدام تکمیل شده اما جفت baseline/post ناقص است — "
                "از ساختن روایت یادگیری سازمانی خودداری می‌شود."
            )
            learn_status = "missing_baseline_post"
            findings.append(
                Finding(
                    id="eval-missing-metrics",
                    type="limitation",
                    title="نبود جفت baseline/post",
                    detail="برای ارزیابی، هنگام ایجاد Act مقدار baseline و هنگام complete مقدار post لازم است.",
                    agent=self.agent_id,
                )
            )
        else:
            status = "completed"
            summary = (
                f"{len(measurable)} اقدام قابل اندازه‌گیری: "
                f"{len(improved)} بهبود · {len(worsened)} بدون بهبود/بدتر."
            )
            learn_status = "measured_association_only"
            if improved and not worsened:
                actions_worked = (
                    f"هم‌زمانی مطلوب در {len(improved)} اقدام مشاهده شد "
                    f"(baseline→post)؛ این association زمانی است و علّیت مداخله اثبات نشده."
                )
            elif improved and worsened:
                actions_worked = (
                    f"نتایج مختلط — {len(improved)} بهبود و {len(worsened)} بدون بهبود "
                    f"(association زمانی؛ نه اثبات علّی)."
                )
            else:
                actions_worked = (
                    "حرکت KPI پس از اقدام‌ها مطلوب نبوده است "
                    "(association زمانی؛ عوامل مخدوش‌گر کنترل نشده‌اند)."
                )
            findings.append(
                Finding(
                    id="eval-measured",
                    type="observation",
                    title="نتیجه Learn loop",
                    detail=actions_worked,
                    agent=self.agent_id,
                )
            )

        evidence = [
            EvidenceItem(
                id="ev-eval-store",
                kind="observation",
                claim=(
                    f"برنامه: {len(plans)} · اقدام: {len(actions)} · تکمیل‌شده: {len(done)} · "
                    f"قابل اندازه‌گیری: {len(measurable)} · بهبودیافته: {len(improved)}"
                ),
                support="پایگاه برنامه — فیلدهای خط پایه و پس از اجرا",
                confidence="high",
                agent=self.agent_id,
            )
        ]
        ctx.shared["evaluation"] = {
            "plans": plans[:10],
            "actions": actions[:10],
            "doneCount": len(done),
            "measurableCount": len(measurable),
            "improved": improved,
            "worsened": worsened,
            "actionsWorkedNarrative": actions_worked,
            "learnStatus": learn_status,
            "causallyValidated": False,
            "fabricatedLearning": False,
        }
        return AgentResult(
            agent_id=self.agent_id,
            agent_name=self.agent_name,
            role=self.role,
            status=status,
            summary=summary,
            findings=findings,
            evidence=evidence,
            outputs=ctx.shared["evaluation"],
            decisions_made=["compare_baseline_post_when_available"],
            needs_human_approval=["confirm_intervention_window", "avoid_causal_overclaim"],
            next_agents_suggested=[],
        )
