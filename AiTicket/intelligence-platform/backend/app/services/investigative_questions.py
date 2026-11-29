from __future__ import annotations

from typing import Any


def answer_investigative_questions(ctx_shared: dict[str, Any], kpi: dict[str, Any], overview: dict[str, Any]) -> list[dict[str, Any]]:
    """
    Autonomous investigative questions a real analyst would ask.
    Answers are deterministic from agent outputs — no LLM invention.
    """
    contribution = ctx_shared.get("contribution") or {}
    regions = contribution.get("region") or []
    depts = contribution.get("department") or []
    volume = overview.get("volume") or {}
    prior = overview.get("priorVolume") or {}
    deep = ctx_shared.get("deepDive") or {}
    process = ctx_shared.get("process") or {}
    target = kpi.get("target") or {}

    questions: list[dict[str, Any]] = []

    # 1. Everywhere or concentrated?
    if regions:
        top3 = sum(float(r.get("share_percent") or 0) for r in regions[:3])
        questions.append(
            {
                "id": "q-geo-concentration",
                "question": "آیا افت/انحراف در همه استان‌هاست یا فقط چند استان؟",
                "answer": (
                    f"سه استان برتر ≈ {round(top3, 1)}٪ از شکایت‌های دوره را دارند "
                    f"(۱) {regions[0]['name']} {regions[0]['share_percent']}٪."
                ),
                "status": "answered",
                "evidenceRefs": ["kpi-region"],
            }
        )
    else:
        questions.append(
            {
                "id": "q-geo-concentration",
                "question": "آیا افت/انحراف در همه استان‌هاست یا فقط چند استان؟",
                "answer": "داده سهم استانی در دسترس نیست.",
                "status": "insufficient_data",
            }
        )

    # 2. Did complaint volume increase?
    cur_c = volume.get("complaints")
    prior_c = prior.get("complaints")
    if cur_c is not None and prior_c is not None:
        delta = cur_c - prior_c
        pct = round(100.0 * delta / prior_c, 1) if prior_c else None
        questions.append(
            {
                "id": "q-volume-change",
                "question": "آیا تعداد شکایت‌ها افزایش یافته است؟",
                "answer": (
                    f"شکایت دوره جاری {cur_c} در برابر {prior_c} دوره قبل "
                    f"({'+' if delta >= 0 else ''}{delta}"
                    + (f" / {pct}٪" if pct is not None else "")
                    + ")."
                ),
                "status": "answered",
            }
        )
    else:
        questions.append(
            {
                "id": "q-volume-change",
                "question": "آیا تعداد شکایت‌ها افزایش یافته است؟",
                "answer": "مقایسه حجم دوره قبل در دسترس نیست.",
                "status": "insufficient_data",
            }
        )

    # 3. Capacity / unfinished proxy
    questions.append(
        {
            "id": "q-capacity",
            "question": "آیا ظرفیت پردازش کاهش یافته است؟",
            "answer": (
                "ظرفیت نیروی انسانی در دیده‌بان به‌صورت مستقیم موجود نیست. "
                "به‌صورت تقریبی، سهم واحدها و میانگین تأخیر گردش کار بررسی می‌شود — نتیجه قطعی نیست."
            ),
            "status": "insufficient_data",
            "note": "Needs HR/staffing source for true capacity",
        }
    )

    # 4. Which stage wait increased?
    by_status = process.get("byStatus") or []
    if by_status:
        from app.services.fa_format import fa_delay_days, fa_percent

        top = by_status[0]
        questions.append(
            {
                "id": "q-stage-delay",
                "question": "کدام مرحله پردازش بیشترین تأخیر را دارد؟",
                "answer": (
                    f"بالاترین میانگین تأخیر در مرحله «{top['name']}» "
                    f"حدود {fa_delay_days(top.get('avgDelay'))} است "
                    f"و سهم گام‌های دارای تأخیر حدود {fa_percent(top.get('delayedShare'))}. "
                    f"{process.get('caveat') or ''}"
                ),
                "status": "answered",
            }
        )
    else:
        questions.append(
            {
                "id": "q-stage-delay",
                "question": "کدام مرحله پردازش بیشترین تأخیر را دارد؟",
                "answer": "خروجی Process Analyst در دسترس نیست.",
                "status": "insufficient_data",
            }
        )

    # 5. Did change coincide with timing break?
    cp = deep.get("changepoint") or {}
    if cp.get("detected"):
        questions.append(
            {
                "id": "q-procedure-timing",
                "question": "آیا تغییر رویه/رویداد سازمانی با افت KPI هم‌زمان بوده؟",
                "answer": (
                    f"نقطه تغییر آماری حول «{cp.get('label')}» دیده شد "
                    f"({cp.get('meanBefore')} → {cp.get('meanAfter')}). "
                    "برای تأیید باید بخشنامه/تصمیم همان بازه در لایه دانش سازمانی بررسی شود (هنوز RAG نیست)."
                ),
                "status": "partial",
            }
        )
    else:
        questions.append(
            {
                "id": "q-procedure-timing",
                "question": "آیا تغییر رویه/رویداد سازمانی با افت KPI هم‌زمان بوده؟",
                "answer": "شکست میانگین معنادار در سری ماهانه دیده نشد؛ هم‌زمانی رویه‌ای قابل ادعا نیست.",
                "status": "answered",
            }
        )

    # 6. Prior actions effect?
    evaluation = ctx_shared.get("evaluation") or {}
    questions.append(
        {
            "id": "q-prior-actions",
            "question": "آیا اقدامات اصلاحی قبلی اثر قابل‌اندازه‌گیری داشته‌اند؟",
            "answer": evaluation.get("actionsWorkedNarrative")
            or "هنوز ارزیابی اقدام قبلی انجام نشده است.",
            "status": "answered" if evaluation else "insufficient_data",
        }
    )

    # 7. Target gap (Detect)
    if target.get("targetValue") is not None and kpi.get("value") is not None:
        gap = float(kpi["value"]) - float(target["targetValue"])
        hib = bool(target.get("higherIsBetter"))
        missed = gap < 0 if hib else gap > 0
        questions.append(
            {
                "id": "q-target-gap",
                "question": "فاصله با هدف چقدر است؟",
                "answer": (
                    f"مقدار {kpi['value']} در برابر هدف {target['targetValue']} "
                    f"(gap={round(gap, 1)}؛ "
                    + ("زیر هدف" if missed else "روی/بالای هدف از منظر جهت بهبود")
                    + f"؛ منبع هدف: {target.get('source')})."
                ),
                "status": "answered",
            }
        )

    # Department concentration
    if depts:
        top3 = sum(float(d.get("share_percent") or 0) for d in depts[:3])
        questions.append(
            {
                "id": "q-dept-concentration",
                "question": "آیا مشکل در چند واحد سازمانی متمرکز است؟",
                "answer": (
                    f"سه واحد برتر ≈ {round(top3, 1)}٪ — "
                    f"«{depts[0]['name']}» {depts[0]['share_percent']}٪."
                ),
                "status": "answered",
            }
        )

    return questions
