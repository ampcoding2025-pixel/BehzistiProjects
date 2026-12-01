"""Structured investigation planner — chooses analytical tasks for a KPI deviation."""

from __future__ import annotations

from typing import Any


def build_investigation_plan(
    kpi: dict[str, Any],
    *,
    max_steps: int = 8,
) -> dict[str, Any]:
    kpi_id = str(kpi.get("id") or "")
    unit = str(kpi.get("unit") or "count")
    misses = bool(kpi.get("missesTarget"))
    gap = kpi.get("gapToTarget")
    delta_rel = kpi.get("deltaRelativePercent")
    if delta_rel is None:
        delta_rel = kpi.get("deltaPercent")
    hib = kpi.get("higherIsBetter")

    problem = {
        "kpiId": kpi_id,
        "label": kpi.get("label"),
        "value": kpi.get("value"),
        "priorValue": kpi.get("priorValue"),
        "target": (kpi.get("target") or {}).get("targetValue"),
        "gapToTargetPp": gap,
        "deltaRelativePercent": delta_rel,
        "deltaPercentagePoints": kpi.get("deltaPercentagePoints"),
        "higherIsBetter": hib,
        "missesTarget": misses,
        "numerator": kpi.get("numerator"),
        "denominator": kpi.get("denominator"),
        "scope": "national-hq",
    }

    questions: list[dict[str, Any]] = [
        {
            "id": "q-define",
            "question": "چه چیزی، به چه میزان، نسبت به کدام مبنا و در چه دوره‌ای تغییر کرده است؟",
            "tool": "kpi_observation",
            "required": True,
        },
        {
            "id": "q-where-rate",
            "question": "کدام استان/واحد بیشترین کشش انحراف نرخ (نه فقط حجم) را دارند؟",
            "tool": "rate_contribution" if unit == "percent" else "volume_contribution",
            "required": True,
        },
        {
            "id": "q-volume-vs-rate",
            "question": "آیا بدتر شدن از افزایش حجم است یا افت نرخ موفقیت؟",
            "tool": "volume_vs_rate_decomposition",
            "required": unit == "percent",
        },
        {
            "id": "q-related",
            "question": "کدام شاخص‌های مرتبط شواهد مستقل می‌دهند و نوع رابطه چیست؟",
            "tool": "discover_related_kpis",
            "required": True,
        },
        {
            "id": "q-process",
            "question": "آیا گلوگاه فرآیند با KPI در سطح پرونده مرتبط است؟",
            "tool": "case_level_process_association"
            if kpi_id == "voice-noise-share"
            else "process_flow_delays",
            "required": misses or (delta_rel is not None and abs(float(delta_rel)) >= 3),
        },
        {
            "id": "q-causal",
            "question": "آیا داده برای شناسایی علّی کافی است؟",
            "tool": "causal_readiness_check",
            "required": True,
        },
        {
            "id": "q-pdca",
            "question": "آیا اقدام تکمیل‌شده قبلی با baseline/post برای Learn موجود است؟",
            "tool": "pdca_evaluation",
            "required": True,
        },
    ]

    tasks: list[dict[str, Any]] = []
    for q in questions:
        if not q.get("required"):
            continue
        tasks.append(
            {
                "id": f"task-{q['id']}",
                "questionId": q["id"],
                "question": q["question"],
                "tool": q["tool"],
                "status": "planned",
                "stopOnInsufficientEvidence": True,
            }
        )
        if len(tasks) >= max_steps:
            break

    return {
        "version": "1.0",
        "problem": problem,
        "questions": questions,
        "tasks": tasks,
        "limits": {
            "maxSteps": max_steps,
            "maxModelCalls": 0,
            "stopWhenRootCauseUnproven": True,
        },
        "stopCriteria": [
            "evidence_validator_blocking",
            "insufficient_case_level_link",
            "max_steps_reached",
        ],
    }


def mark_task(
    plan: dict[str, Any],
    tool: str,
    *,
    status: str,
    result_summary: str,
    evidence_status: str = "ANALYTICAL_FINDING",
) -> dict[str, Any]:
    for task in plan.get("tasks") or []:
        if task.get("tool") == tool and task.get("status") == "planned":
            task["status"] = status
            task["resultSummary"] = result_summary
            task["evidenceStatus"] = evidence_status
            break
    return plan
