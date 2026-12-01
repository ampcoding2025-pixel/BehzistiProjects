"""Build structured management report sections A–J."""

from __future__ import annotations

from typing import Any

from app.agents.types import ManagementIntelligenceReport
from app.services.fa_format import fa_delay_days, fa_number, fa_percent


def _severity(kpi: dict[str, Any]) -> str:
    if kpi.get("missesTarget"):
        gap = abs(float(kpi.get("gapToTarget") or 0))
        return "critical" if gap >= 10 else "warning"
    delta = kpi.get("deltaRelativePercent")
    if delta is None:
        delta = kpi.get("deltaPercent")
    if delta is not None and abs(float(delta)) >= 5:
        return "warning"
    return "info"


def build_management_report_aj(
    ctx_shared: dict[str, Any],
    *,
    kpi: dict[str, Any],
    questions: list[dict[str, Any]],
    agent_results: dict[str, Any],
    investigation_plan: dict[str, Any] | None = None,
) -> ManagementIntelligenceReport:
    label = kpi.get("label") or kpi.get("id") or "شاخص"
    value = kpi.get("value")
    unit = kpi.get("unit")
    value_txt = fa_percent(value) if unit == "percent" and value is not None else fa_number(value)
    target = kpi.get("target") or {}
    target_val = target.get("targetValue")
    gap = kpi.get("gapToTarget")
    hib = target.get("higherIsBetter", kpi.get("higherIsBetter"))
    prior = kpi.get("priorValue")
    delta_pp = kpi.get("deltaPercentagePoints")
    delta_rel = kpi.get("deltaRelativePercent")
    if delta_rel is None:
        delta_rel = kpi.get("deltaPercent")

    # ——— A. Executive Summary ———
    t_txt = fa_percent(target_val) if unit == "percent" and target_val is not None else fa_number(target_val)
    exec_lines = [
        f"شاخص: {label}",
        f"مقدار فعلی: {value_txt}",
        f"هدف رسمی: {t_txt}" if target_val is not None else "هدف رسمی: ثبت نشده",
        f"فاصله مطلق از هدف: {fa_number(gap)} واحد"
        if gap is not None
        else "فاصله از هدف: نامشخص",
    ]
    if prior is not None:
        exec_lines.append(f"دوره قبل: {fa_number(prior)}")
    if unit == "percent" and delta_pp is not None:
        exec_lines.append(f"تغییر مطلق (واحد درصدی): {fa_number(delta_pp)}")
    if delta_rel is not None:
        exec_lines.append(f"تغییر نسبی: {fa_number(delta_rel)}٪")
    severity = _severity(kpi)
    exec_lines.append(f"شدت: {severity}")
    validation = ctx_shared.get("evidenceValidation") or {}
    dq = "قابل اتکا برای انتشار شواهدمحور" if validation.get("ok") else "نیازمند بازبینی سازگاری شواهد"
    if validation.get("blocking"):
        dq = "مسدود — ناسازگاری شواهد"
    exec_lines.append(f"وضعیت کیفیت داده/شواهد: {dq}")
    executive_summary = " · ".join(exec_lines)

    # ——— B. What Happened ———
    what_parts = [f"شاخص «{label}» در دوره بررسی برابر {value_txt} است."]
    if target_val is not None and gap is not None:
        if hib is True:
            direction = "کمتر از هدف" if float(gap) < 0 else "بهتر از هدف"
        elif hib is False:
            direction = "بیشتر از هدف (نامطلوب)" if float(gap) > 0 else "کمتر/بهتر از هدف"
        else:
            direction = "فاصله از هدف"
        what_parts.append(
            f"هدف رسمی {t_txt} تعیین شده و {direction} حدود {fa_number(abs(float(gap)))} واحد است."
        )
    if prior is not None:
        what_parts.append(f"مقدار دوره قبل برابر {fa_number(prior)} بوده است.")
    if unit == "percent" and delta_pp is not None:
        what_parts.append(
            f"تغییر مطلق نسبت به دوره قبل حدود {fa_number(delta_pp)} واحد درصدی است."
        )
    if delta_rel is not None:
        if hib is False:
            trend = "بدتر شدن" if float(delta_rel) > 0 else "بهبود" if float(delta_rel) < 0 else "ثبات"
        elif hib is True:
            trend = "بهبود" if float(delta_rel) > 0 else "بدتر شدن" if float(delta_rel) < 0 else "ثبات"
        else:
            trend = "افزایش" if float(delta_rel) > 0 else "کاهش" if float(delta_rel) < 0 else "ثبات"
        what_parts.append(
            f"تغییر نسبی حدود {fa_number(abs(float(delta_rel)))} درصد ({trend}) است "
            f"— این تغییر نسبی است نه لزوماً واحد درصدی."
        )
    if kpi.get("missesTarget"):
        what_parts.append("شاخص از هدف تعیین‌شده فاصله گرفته و نیازمند توجه مدیریتی است.")
    what = " ".join(what_parts)

    # ——— C / D Where + Contribution ———
    contribution = ctx_shared.get("contribution") or {}
    measure = ctx_shared.get("contributionMeasure") or "volume_share"
    process = ctx_shared.get("process") or {}
    case_link = ctx_shared.get("caseLevelAssociation") or process.get("caseLevelAssociation") or {}

    where_bits: list[str] = []
    contrib_bits: list[str] = []
    for dim, title in (("region", "استان"), ("department", "واحد"), ("subject", "موضوع")):
        rows = contribution.get(dim) or []
        if not rows:
            continue
        top = rows[0]
        if top.get("measureType") == "kpi_rate":
            line = (
                f"{title} «{top.get('name')}»: نرخ ≈ {fa_percent(top.get('rate_percent'))} · "
                f"کشش انحراف ≈ {fa_number(top.get('deviationPullVsTargetPp'))} واحد درصدی · "
                f"سهم حجمی مخرج ≈ {fa_percent(top.get('volume_share_percent'))}"
            )
            where_bits.append(line)
            contrib_bits.append(
                f"{line} (معیار: deviationPullVsTargetPp روی نرخ بخشی)."
            )
        else:
            line = (
                f"{title} «{top.get('name')}»: سهم حجمی ≈ {fa_percent(top.get('share_percent'))} · "
                f"{fa_number(top.get('value'), 0)} مورد"
            )
            where_bits.append(line)
            contrib_bits.append(f"{line} (معیار: volume_share — نه نرخ KPI).")

    by_status = process.get("byStatus") or []
    if by_status:
        top = by_status[0]
        where_bits.append(
            f"مرحله گردش‌کار «{top.get('name')}»: میانگین تأخیر ≈ "
            f"{fa_delay_days(top.get('avgDelay'))}"
        )
    if case_link.get("enabled"):
        where_bits.append(
            f"پیوند موردی صوت/غیرصوت: {case_link.get('evidenceStatus')} · "
            f"اختلاف تأخیر ≈ {fa_number(case_link.get('delayDifferenceDays'))} روز"
        )

    where = " ".join(where_bits) if where_bits else "تمرکز جغرافیایی/سازمانی قابل‌اتکا استخراج نشد."
    if measure == "kpi_rate":
        contrib_intro = (
            "کشش انحراف نسبت به هدف ملی با وزن مخرج بخشی محاسبه شده است "
            "(نه صرفاً سهم حجمی شکایت)."
        )
    else:
        contrib_intro = "مشارکت بر اساس سهم حجمی شمارش شده است؛ برای شاخص نرخ باید با احتیاط تفسیر شود."
    contribution_text = contrib_intro + " " + (" ".join(contrib_bits) if contrib_bits else "")

    # ——— E / F Hypotheses + root cause ———
    hyps = ctx_shared.get("hypotheses") or []
    hyp_lines: list[str] = []
    for h in hyps[:6]:
        status = h.get("evidenceStatus") or h.get("status") or "hypothesis"
        conf = h.get("strength") or h.get("confidence") or "medium"
        req = h.get("required_for_validation") or h.get("requiredForValidation") or []
        hyp_lines.append(
            f"[{status}/{conf}] {h.get('statement') or h.get('id')}"
            + (f" — نیاز به: {'، '.join(str(x) for x in req[:3])}" if req else "")
        )
    why = (
        "فرضیه‌های قابل بررسی (علت تأیید نشده): " + " | ".join(hyp_lines)
        if hyp_lines
        else (
            "شواهد کافی برای شناسایی علت ریشه‌ای در دست نیست "
            "(insufficient evidence)."
        )
    )

    confirmed = [
        h
        for h in hyps
        if str(h.get("status") or "").lower() in {"causal_supported", "human_verified"}
        or str(h.get("evidenceStatus") or "").upper() == "CAUSAL_SUPPORTED"
    ]
    if confirmed:
        root_cause = " ".join(str(h.get("statement") or "") for h in confirmed[:2])
        root_cause_status = "confirmed"
    else:
        root_cause = (
            "Root cause has not yet been established. The following hypotheses require further "
            "investigation. / علت ریشه‌ای هنوز تأیید نشده است؛ فرضیه‌های بالا نیازمند بررسی بیشترند."
        )
        root_cause_status = "insufficient_evidence"

    # ——— Evidence summary ———
    evidence_summary: list[str] = []
    for result in (agent_results or {}).values():
        findings = getattr(result, "findings", None) or []
        for f in findings:
            if getattr(f, "type", None) in {"limitation"}:
                continue
            title = (getattr(f, "title", None) or "").strip()
            detail = (getattr(f, "detail", None) or "").strip()
            if title and detail:
                evidence_summary.append(f"{title}: {detail}")
            elif title:
                evidence_summary.append(title)
            if len(evidence_summary) >= 8:
                break
        if len(evidence_summary) >= 8:
            break
    for q in questions:
        if q.get("status") in {"answered", "partial"} and q.get("answer"):
            evidence_summary.append(f"{q['question']} {q['answer']}")
        if len(evidence_summary) >= 12:
            break

    # ——— G. What to do ———
    recs = ctx_shared.get("recommendations") or []
    what_to_do = [r["title"] for r in recs if r.get("title")] or [
        "ثبت برنامه و اقدام اصلاحی با مالک مشخص و خط پایه اندازه‌گیری"
    ]
    action_details: list[dict[str, Any]] = []
    for r in recs:
        action_details.append(
            {
                "id": r.get("id"),
                "title": r.get("title"),
                "why": r.get("rationale"),
                "findingIds": r.get("linkedFindingIds") or [],
                "owner": r.get("ownerHint"),
                "priority": r.get("priority"),
                "deadline": r.get("deadlineHint"),
                "expectedOutcome": r.get("expectedImpact"),
                "successMetric": r.get("successMetric"),
                "mechanism": r.get("mechanism"),
                "publishAsEvidenceBased": r.get("publishAsEvidenceBased", True),
                "evidenceGate": r.get("evidenceGate"),
            }
        )

    if recs:
        expected_bits = []
        for r in recs[:3]:
            impact = (r.get("expectedImpact") or "").strip()
            title = (r.get("title") or "").strip()
            if title and impact:
                expected_bits.append(f"با اجرای «{title}»، انتظار می‌رود {impact}.")
            elif impact:
                expected_bits.append(impact)
        expected = " ".join(expected_bits) if expected_bits else (
            "پس از تعیین مالک و ثبت اقدام، اثر مورد انتظار قابل اندازه‌گیری خواهد بود."
        )
    else:
        expected = "پس از تعیین مالک و ثبت اقدام، اثر مورد انتظار قابل اندازه‌گیری خواهد بود."

    # ——— H. Unknowns ———
    unknowns: list[str] = []
    if case_link.get("evidenceStatus") == "INSUFFICIENT_EVIDENCE" or (
        kpi.get("id") == "voice-noise-share" and not case_link.get("causallyValidated")
    ):
        unknowns.append(
            "پیوند علّی تأخیر گردش‌کار با ثبت SubjectId=357 تأیید نشده است."
        )
    if not confirmed:
        unknowns.append("علت ریشه‌ای تأییدشده وجود ندارد.")
    for w in (validation.get("warnings") or [])[:5]:
        unknowns.append(str(w))
    for b in (validation.get("blocking") or [])[:3]:
        unknowns.append(f"مسدودکننده: {b}")
    if investigation_plan and investigation_plan.get("tasks"):
        open_tasks = [
            t for t in investigation_plan["tasks"] if t.get("status") in {"planned", "blocked"}
        ]
        for t in open_tasks[:3]:
            unknowns.append(f"وظیفه باز: {t.get('question') or t.get('tool')}")
    unknowns_text = " ".join(unknowns) if unknowns else "محدودیت تحلیلی عمده‌ای گزارش نشد."

    # ——— I. PDCA ———
    evaluation = ctx_shared.get("evaluation") or {}
    pdca = {
        "plan": "ثبت برنامه با هدف کمی، مالک، و معیار موفقیت همان KPI",
        "do": "اجرای فقط اقدامات تأییدشده انسانی با ثبت تاریخ شروع",
        "check": (
            "مقایسه baseline/post روی صورت و مخرج؛ بدون جفت اندازه‌گیری، Learn ادعا نمی‌شود"
            if not evaluation.get("measurableCount")
            else f"اقدامات قابل اندازه‌گیری: {evaluation.get('measurableCount')}"
        ),
        "act": "اصلاح برنامه بر اساس نتیجه Check — نه روایت ساختگی",
    }
    pdca_text = (
        f"Plan: {pdca['plan']} · Do: {pdca['do']} · Check: {pdca['check']} · Act: {pdca['act']}"
    )

    # ——— J. Learning ———
    actions_worked = evaluation.get("actionsWorkedNarrative") or (
        "تا کنون اقدام تکمیل‌شده‌ای با خط پایه قابل مقایسه برای این شاخص ثبت نشده است."
    )
    # Never invent learning
    if not evaluation.get("measurableCount"):
        actions_worked = (
            "یادگیری سازمانی قابل اتکا موجود نیست — هیچ جفت baseline/post اندازه‌گیری‌شده‌ای ثبت نشده. "
            + str(actions_worked)
        )
    follow_up = (
        "پس از ثبت برنامه و اقدام، با تکمیل اجرا می‌توان اثر قبل و بعد شاخص را سنجید "
        "و در دوره بعد همان سؤالات تحقیقی را تکرار کرد."
    )

    sections = {
        "A_executiveSummary": executive_summary,
        "B_whatHappened": what,
        "C_where": where,
        "D_contribution": contribution_text,
        "E_hypotheses": why,
        "F_rootCause": root_cause,
        "G_actions": action_details,
        "H_unknowns": unknowns_text,
        "I_pdca": pdca,
        "J_learning": actions_worked,
    }

    return ManagementIntelligenceReport(
        what_happened=what,
        why=why,
        evidence_summary=evidence_summary[:12],
        what_to_do=what_to_do,
        expected_impact=expected,
        follow_up=follow_up,
        actions_worked=actions_worked,
        executive_summary=executive_summary,
        where=where,
        contribution=contribution_text,
        root_cause=root_cause,
        unknowns=unknowns_text,
        pdca=pdca_text,
        action_details=action_details,
        sections=sections,
        epistemic_status={
            "facts": "مقادیر شاخص، هدف، سهم‌بندی و تجمیع تأخیر گردش کار",
            "associations": "بخش‌ها، نقطه تغییر، میانگین تأخیر، پیوند موردی صوت/غیرصوت",
            "hypotheses": f"{len(hyps)} فرضیه تولیدشده",
            "causalClaims": "ادعای علّی قطعی مطرح نشده است"
            if root_cause_status != "confirmed"
            else "حداقل یک فرضیه تأییدشده وجود دارد",
            "rootCauseStatus": root_cause_status,
            "humanVerificationRequired": True,
            "dataQuality": dq,
            "severity": severity,
        },
    )
