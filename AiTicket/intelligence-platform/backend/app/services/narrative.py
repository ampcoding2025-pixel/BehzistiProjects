from __future__ import annotations

from typing import Any

import httpx

from app.config import Settings


class NarrativeService:
    def __init__(self, settings: Settings):
        self.settings = settings

    def build(
        self,
        *,
        kpi: dict[str, Any],
        findings: list[dict[str, Any]],
        evidence: list[dict[str, Any]],
        by_region: list[dict[str, Any]],
        by_department: list[dict[str, Any]],
        meta: dict[str, Any],
        use_llm: bool = True,
        extra_context: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        deterministic = self._deterministic(kpi, findings, by_region, by_department, meta, extra_context)
        if not use_llm or not self.settings.llm_configured:
            return {
                "mode": "deterministic",
                "text": deterministic,
                "model": None,
                "warning": None if self.settings.llm_configured else "LLM not configured — using rule-based narrative",
            }

        try:
            llm_text = self._call_llm(
                kpi, findings, evidence, by_region, by_department, meta, extra_context
            )
            return {
                "mode": "llm",
                "text": llm_text,
                "model": self.settings.llm_model,
                "warning": "Generated from aggregates only; verify before management decisions.",
            }
        except Exception as exc:  # noqa: BLE001
            return {
                "mode": "deterministic_fallback",
                "text": deterministic,
                "model": self.settings.llm_model,
                "warning": f"LLM failed ({exc}); fell back to deterministic narrative",
            }

    def _deterministic(
        self,
        kpi: dict[str, Any],
        findings: list[dict[str, Any]],
        by_region: list[dict[str, Any]],
        by_department: list[dict[str, Any]],
        meta: dict[str, Any],
        extra_context: dict[str, Any] | None = None,
    ) -> str:
        lines = [
            f"۱) چه اتفاقی افتاد؟ شاخص «{kpi['label']}» در دوره «{meta.get('periodLabel')}» برابر {kpi.get('value')} است.",
        ]
        if kpi.get("deltaPercent") is not None:
            lines.append(
                f"۲) شدت انحراف نسبت به دوره قبل حدود {abs(kpi['deltaPercent']):.1f}٪ است "
                f"(مقدار قبلی: {kpi.get('priorValue')})."
            )
        else:
            lines.append("۲) مقایسه دوره‌ای در دسترس نیست (بازه کامل یا داده ناکافی).")

        if by_region:
            top = ", ".join(f"{r['name']} ({r['share_percent']}٪)" for r in by_region[:3])
            lines.append(f"۳) کجا؟ بیشترین سهم استانی شکایت‌ها: {top}.")
        if by_department:
            top = ", ".join(f"{d['name']} ({d['share_percent']}٪)" for d in by_department[:3])
            lines.append(f"۴) کدام واحد؟ بیشترین سهم واحد: {top}.")

        if extra_context and extra_context.get("changepoint"):
            cp = extra_context["changepoint"]
            if cp.get("detected"):
                lines.append(
                    f"۵) از کی؟ نقطه تغییر تقریبی نرخ پاسخ حول «{cp.get('label')}» "
                    f"({cp.get('meanBefore')} ← {cp.get('meanAfter')})."
                )
            else:
                lines.append("۵) از کی؟ در سری ۱۲ماهه شکست میانگین معنادار دیده نشد.")

        if extra_context and extra_context.get("worstSubjectsByReplyRate"):
            worst = extra_context["worstSubjectsByReplyRate"][:3]
            detail = "، ".join(f"{s['name']} ({s['value']}٪)" for s in worst)
            lines.append(f"۶) کدام موضوعات ضعیف‌ترند؟ {detail}.")

        lines.append(
            "۷) علت محتمل؟ سهم‌بندی و نقطه تغییر فقط فرضیه می‌سازند؛ علت علّی تأیید نشده است."
        )
        lines.append(
            "۸) اقدام پیشنهادی: (الف) تمرکز روی موضوعات با نرخ پاسخ پایین، "
            "(ب) جدا نگه داشتن پیام‌های صوتی غیرقابل پیگیری از شاخص پاسخ، "
            "(ج) ثبت برنامه و اقدام با مسئول مشخص و مهلت."
        )
        lines.append(
            "۹) سنجش اثربخشی: نرخ پاسخ ماهانه و نرخ پاسخ همان موضوعات را در دوره بعد مقایسه کنید."
        )
        for f in findings:
            if f.get("type") == "limitation":
                lines.append(f"۱۰) محدودیت: {f.get('detail')}")
                break
        return "\n".join(lines)

    def _call_llm(
        self,
        kpi: dict[str, Any],
        findings: list[dict[str, Any]],
        evidence: list[dict[str, Any]],
        by_region: list[dict[str, Any]],
        by_department: list[dict[str, Any]],
        meta: dict[str, Any],
        extra_context: dict[str, Any] | None = None,
    ) -> str:
        payload = {
            "kpi": {k: kpi[k] for k in ("id", "label", "value", "unit", "deltaPercent", "priorValue") if k in kpi},
            "period": meta.get("periodLabel"),
            "source": meta.get("source"),
            "findings": findings,
            "evidence": evidence,
            "topRegions": by_region[:5],
            "topDepartments": by_department[:5],
            "deepDive": {
                "changepoint": (extra_context or {}).get("changepoint"),
                "worstSubjectsByReplyRate": (extra_context or {}).get("worstSubjectsByReplyRate"),
                "bestSubjectsByReplyRate": (extra_context or {}).get("bestSubjectsByReplyRate"),
                "voiceNoiseContrast": (extra_context or {}).get("voiceNoiseContrast"),
            }
            if extra_context
            else None,
        }
        system = (
            "You are an organizational analyst for Behzisti (Iran welfare). "
            "Write a clear Persian management narrative answering: what happened, significance, where, "
            "contributing segments, likely hypotheses (not proven causes), recommended actions, and how to measure. "
            "Use ONLY the provided JSON aggregates. Never invent numbers. "
            "Explicitly say causation is not proven. Keep under 350 Persian words."
        )
        body = {
            "model": self.settings.llm_model,
            "temperature": 0.2,
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": f"Investigate this KPI using aggregates only:\n{payload}"},
            ],
        }
        headers = {
            "Authorization": f"Bearer {self.settings.llm_api_key}",
            "Content-Type": "application/json",
        }
        url = self.settings.llm_base_url.rstrip("/") + "/chat/completions"
        with httpx.Client(timeout=self.settings.llm_timeout_seconds) as client:
            resp = client.post(url, headers=headers, json=body)
            resp.raise_for_status()
            data = resp.json()
        return data["choices"][0]["message"]["content"].strip()
