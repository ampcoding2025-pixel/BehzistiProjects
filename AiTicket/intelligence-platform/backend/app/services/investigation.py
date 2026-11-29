from __future__ import annotations

from typing import Any

from app.didban.filters import PeriodFilter
from app.didban.repository import DidbanRepository, kpi_values_from_volume
from app.services.changepoint import detect_mean_shift_changepoint
from app.services.narrative import NarrativeService


from app.semantic.kpi_registry import kpi_metric_map

KPI_METRIC_MAP = kpi_metric_map()


class InvestigationService:
    def __init__(self, repo: DidbanRepository, narrative: NarrativeService):
        self.repo = repo
        self.narrative = narrative

    def overview(self, filt: PeriodFilter) -> dict[str, Any]:
        frm, to, period_label = filt.resolve_range()
        prior_from, prior_to = filt.prior_range()
        current = self.repo.volume_bundle(filt)
        prior = (
            self.repo.volume_bundle(filt, prior_from, prior_to)
            if prior_from and prior_to
            else None
        )
        kpis = kpi_values_from_volume(current, prior)
        trend = self.repo.monthly_trend(filt)
        return {
            "meta": {
                "source": self.repo.source,
                "periodLabel": period_label,
                "from": frm.isoformat() if frm else None,
                "to": to.isoformat() if to else None,
                "scope": "national-hq",
                "domainNote": "منبع: دیده‌بان بهزیستی — محاسبات قطعی SQL/Python؛ روایت اختیاری LLM فقط روی اعداد تجمیعی.",
            },
            "kpis": kpis,
            "volumeTrend": trend,
            "volume": current,
            "priorVolume": prior,
        }

    def investigate(self, kpi_id: str, filt: PeriodFilter, *, use_llm: bool = True) -> dict[str, Any]:
        if kpi_id not in KPI_METRIC_MAP:
            raise ValueError(f"Unknown KPI id: {kpi_id}")

        overview = self.overview(filt)
        kpi = next((k for k in overview["kpis"] if k["id"] == kpi_id), None)
        if kpi is None:
            raise ValueError(f"KPI not found: {kpi_id}")

        by_region = self.repo.contribution(filt, "region", subject_class_id=1)
        by_department = self.repo.contribution(filt, "department", subject_class_id=1)
        by_subject = self.repo.contribution(filt, "subject", subject_class_id=1)

        deep: dict[str, Any] | None = None
        methods = [
            "period_comparison",
            "pareto_contribution",
            "deterministic_story_rules",
            "optional_llm_narrative_on_aggregates",
        ]

        if kpi_id == "d1-complaint-ex-voice":
            deep = self._d1x_deep_dive(filt)
            methods.extend(
                [
                    "d1x_monthly_series",
                    "mean_shift_changepoint",
                    "d1x_subject_reply_drill",
                ]
            )

        findings = self._deterministic_findings(
            kpi, by_region, by_department, by_subject, overview, deep=deep
        )
        evidence = [
            {
                "id": "ev-kpi",
                "kind": "observation",
                "claim": f"{kpi['label']} = {kpi['value']} ({kpi.get('unit')})",
                "support": "Didban aggregate for selected period",
                "confidence": "high" if overview["meta"]["source"] == "didban" else "illustrative",
            },
            {
                "id": "ev-pareto-region",
                "kind": "association",
                "claim": (
                    f"Top province share ≈ {by_region[0]['share_percent']}٪ ({by_region[0]['name']})"
                    if by_region
                    else "No region contribution rows"
                ),
                "support": "Pareto contribution by Inform.RegionId on complaints",
                "confidence": "medium",
            },
        ]

        if deep and deep.get("changepoint"):
            cp = deep["changepoint"]
            evidence.append(
                {
                    "id": "ev-changepoint",
                    "kind": "association" if cp.get("detected") else "limitation",
                    "claim": (
                        f"D1x mean shift near {cp.get('label')}: "
                        f"{cp.get('meanBefore')} → {cp.get('meanAfter')} "
                        f"(Δ={cp.get('absoluteShift')})"
                        if cp.get("detected")
                        else "No significant single mean-shift change-point in D1x monthly series"
                    ),
                    "support": "mean_shift_single_break on monthly D1x aggregates",
                    "confidence": "medium" if cp.get("detected") else "low",
                }
            )

        if deep and deep.get("subjectDrill"):
            tops = [s for s in deep["subjectDrill"] if not s.get("isVoiceNoise")][:3]
            if tops:
                evidence.append(
                    {
                        "id": "ev-subject-drill",
                        "kind": "association",
                        "claim": " · ".join(
                            f"{s['name']}: {s['value']}% ({s['with_reply']}/{s['eligible']})" for s in tops
                        ),
                        "support": "Per-subject D1x reply rate (ex-voice)",
                        "confidence": "high" if overview["meta"]["source"] == "didban" else "illustrative",
                    }
                )

        evidence.append(
            {
                "id": "ev-caveat",
                "kind": "limitation",
                "claim": "Contribution and change-points are not causation. Root cause needs process/HR/policy evidence beyond Didban counts.",
                "support": "Methodology rule",
                "confidence": "high",
            }
        )

        narrative = self.narrative.build(
            kpi=kpi,
            findings=findings,
            evidence=evidence,
            by_region=by_region,
            by_department=by_department,
            meta=overview["meta"],
            use_llm=use_llm,
            extra_context=deep,
        )

        return {
            "kpi": kpi,
            "meta": overview["meta"],
            "findings": findings,
            "evidence": evidence,
            "contribution": {
                "region": by_region,
                "department": by_department,
                "subject": by_subject,
            },
            "deepDive": deep,
            "narrative": narrative,
            "methodsUsed": methods,
            "epistemicStatus": {
                "facts": "KPI values, contribution counts, D1x monthly rates, subject reply rates",
                "associations": "Segment shares, period deltas, mean-shift timing",
                "causalClaims": "None — change-point and drill are associative",
                "humanVerificationRequired": True,
            },
        }

    def _d1x_deep_dive(self, filt: PeriodFilter) -> dict[str, Any]:
        series = self.repo.d1x_monthly_series(filt, months=12)
        # Drop null months (no eligible complaints)
        usable = [p for p in series if p.get("value") is not None]
        changepoint = detect_mean_shift_changepoint(usable)
        subject_drill = self.repo.d1x_subject_drill(filt, top_n=12)
        worst = sorted(
            [s for s in subject_drill if not s.get("isVoiceNoise") and (s.get("eligible") or 0) >= 20],
            key=lambda s: (s.get("value") is None, s.get("value") if s.get("value") is not None else 999),
        )[:5]
        best = sorted(
            [s for s in subject_drill if not s.get("isVoiceNoise") and (s.get("eligible") or 0) >= 20],
            key=lambda s: -(s.get("value") or 0),
        )[:5]
        voice = next((s for s in subject_drill if s.get("isVoiceNoise")), None)
        return {
            "kpiFocus": "d1-complaint-ex-voice",
            "series": usable,
            "changepoint": changepoint,
            "subjectDrill": subject_drill,
            "worstSubjectsByReplyRate": worst,
            "bestSubjectsByReplyRate": best,
            "voiceNoiseContrast": voice,
            "interpretationGuide": {
                "d1x": "Reply availability on complaints excluding SubjectId 357",
                "changepoint": "When monthly D1x mean shifted — timing association only",
                "subjectDrill": "Which complaint subjects drive low/high reply capture",
            },
        }

    def _deterministic_findings(
        self,
        kpi: dict[str, Any],
        by_region: list[dict[str, Any]],
        by_department: list[dict[str, Any]],
        by_subject: list[dict[str, Any]],
        overview: dict[str, Any],
        *,
        deep: dict[str, Any] | None = None,
    ) -> list[dict[str, Any]]:
        findings: list[dict[str, Any]] = []
        delta = kpi.get("deltaPercent")
        direction = "بهبود" if (delta or 0) > 0 else "افت" if (delta or 0) < 0 else "ثبات"
        findings.append(
            {
                "id": "f-delta",
                "type": "observation",
                "title": "تغییر نسبت به دوره قبل",
                "detail": (
                    f"شاخص «{kpi['label']}» در دوره جاری {kpi['value']} است"
                    + (f" و نسبت به دوره قبل حدود {abs(delta):.1f}٪ {direction} داشته است." if delta is not None else ".")
                ),
            }
        )
        if by_region:
            top = by_region[0]
            findings.append(
                {
                    "id": "f-region",
                    "type": "association",
                    "title": "بیشترین سهم استانی از شکایت‌ها",
                    "detail": f"استان «{top['name']}» حدود {top['share_percent']}٪ از شکایت‌های دوره‌ای را تشکیل می‌دهد (تعداد {top['value']}).",
                }
            )
        if by_department:
            top = by_department[0]
            findings.append(
                {
                    "id": "f-dept",
                    "type": "association",
                    "title": "بیشترین سهم واحد سازمانی",
                    "detail": f"واحد «{top['name']}» حدود {top['share_percent']}٪ از شکایت‌ها را دارد (تعداد {top['value']}).",
                }
            )
        if by_subject:
            top = by_subject[0]
            findings.append(
                {
                    "id": "f-subject",
                    "type": "association",
                    "title": "موضوع غالب شکایت",
                    "detail": f"موضوع «{top['name']}» با سهم تقریبی {top['share_percent']}٪ در صدر است.",
                }
            )

        vol = overview.get("volume") or {}
        if vol.get("voice_noise_share") is not None:
            findings.append(
                {
                    "id": "f-voice",
                    "type": "hypothesis",
                    "title": "فرضیه نویز ورودی صوتی",
                    "detail": (
                        f"سهم پیام‌های صوتی غیرقابل پیگیری از شکایت‌ها ≈ {vol['voice_noise_share']}٪ است. "
                        "D1x این نویز را از مخرج خارج می‌کند تا نرخ پاسخ شکایات قابل‌پیگیری شفاف‌تر شود."
                    ),
                }
            )

        if deep:
            cp = deep.get("changepoint") or {}
            if cp.get("detected"):
                dir_fa = "افزایش" if cp.get("direction") == "up" else "کاهش"
                findings.append(
                    {
                        "id": "f-changepoint",
                        "type": "association",
                        "title": "نقطه تغییر زمانی D1x",
                        "detail": (
                            f"از حدود «{cp.get('previousLabel')}» به «{cp.get('label')}» میانگین ماهانه D1x "
                            f"از {cp.get('meanBefore')} به {cp.get('meanAfter')} تغییر کرده است ({dir_fa}). "
                            f"{cp.get('caveat')}"
                        ),
                    }
                )
            else:
                findings.append(
                    {
                        "id": "f-changepoint-none",
                        "type": "observation",
                        "title": "نقطه تغییر معنادار یافت نشد",
                        "detail": "در سری ماهانه ۱۲ماهه D1x، یک شکست میانگین معنادار با آستانه فعلی تشخیص داده نشد.",
                    }
                )

            worst = deep.get("worstSubjectsByReplyRate") or []
            if worst:
                detail = "؛ ".join(
                    f"{s['name']} ≈ {s['value']}٪ ({s['with_reply']}/{s['eligible']})" for s in worst[:3]
                )
                findings.append(
                    {
                        "id": "f-subject-drill-worst",
                        "type": "association",
                        "title": "موضوعات با کمترین نرخ پاسخ (D1x)",
                        "detail": f"با حداقل ۲۰ پرونده واجد شرایط: {detail}",
                    }
                )

            best = deep.get("bestSubjectsByReplyRate") or []
            if best:
                detail = "؛ ".join(
                    f"{s['name']} ≈ {s['value']}٪ ({s['with_reply']}/{s['eligible']})" for s in best[:3]
                )
                findings.append(
                    {
                        "id": "f-subject-drill-best",
                        "type": "association",
                        "title": "موضوعات با بالاترین نرخ پاسخ (D1x)",
                        "detail": f"با حداقل ۲۰ پرونده واجد شرایط: {detail}",
                    }
                )

        findings.append(
            {
                "id": "f-insufficient-cause",
                "type": "limitation",
                "title": "علت ریشه‌ای هنوز تأیید نشده",
                "detail": (
                    "با داده‌های فعلی دیده‌بان فقط سهم‌بندی، نرخ پاسخ موضوعی و تغییر زمانی قابل اثبات است. "
                    "علت سازمانی (نیرو، فرآیند، بخشنامه) نیازمند شواهد خارج از شمارش پرونده است."
                ),
            }
        )
        return findings
