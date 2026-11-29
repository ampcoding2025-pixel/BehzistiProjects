from __future__ import annotations

from typing import Any


def _mean_std(values: list[float]) -> tuple[float, float]:
    n = len(values)
    if n == 0:
        return 0.0, 0.0
    m = sum(values) / n
    if n < 2:
        return m, 0.0
    var = sum((v - m) ** 2 for v in values) / (n - 1)
    return m, var**0.5


_DIM_FA = {
    "region": "استان",
    "department": "واحد سازمانی",
    "subject": "موضوع",
    "status": "وضعیت",
}

_DIR_FA = {
    "up": "صعودی",
    "down": "نزولی",
    "rise": "صعودی",
    "fall": "نزولی",
}


def detect_kpi_anomalies(
    kpi: dict[str, Any],
    *,
    series: list[dict[str, Any]] | None = None,
    concentration: dict[str, Any] | None = None,
    changepoint: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    """
    Rule-based anomaly flags on approved aggregates (associations, not causation).
    Returns machine `rule` plus Persian `title` / `detail` for manager UI.
    """
    anomalies: list[dict[str, Any]] = []
    hib = kpi.get("higherIsBetter")
    value = kpi.get("value")
    gap = kpi.get("gapToTarget")
    delta = kpi.get("deltaPercent")
    target_val = (kpi.get("target") or {}).get("targetValue")

    if kpi.get("missesTarget") and gap is not None:
        severity = "critical" if abs(float(gap)) >= 10 else "warning"
        rule = "severe_target_breach" if severity == "critical" else "target_breach"
        anomalies.append(
            {
                "id": "anom-target-breach",
                "rule": rule,
                "severity": severity,
                "title": "انحراف شدید از هدف" if rule == "severe_target_breach" else "انحراف از هدف",
                "detail": f"فاصله از هدف {gap} در برابر هدف {target_val}",
            }
        )

    if delta is not None:
        worsening = False
        if hib is True:
            worsening = float(delta) <= -5
        elif hib is False:
            worsening = float(delta) >= 5
        else:
            worsening = abs(float(delta)) >= 15
        if worsening:
            anomalies.append(
                {
                    "id": "anom-period-delta",
                    "rule": "large_period_delta",
                    "severity": "critical" if abs(float(delta)) >= 15 else "warning",
                    "title": "تغییر زیاد نسبت به دوره قبل",
                    "detail": f"تغییر دوره‌ای {delta}٪",
                }
            )

    values = [float(p["value"]) for p in (series or []) if p.get("value") is not None]
    if value is not None and len(values) >= 4:
        hist = values[:-1]
        m, s = _mean_std(hist)
        if s > 0:
            z = (float(value) - m) / s
            bad = (hib is True and z <= -2.0) or (hib is False and z >= 2.0) or (hib is None and abs(z) >= 2.5)
            if bad:
                anomalies.append(
                    {
                        "id": "anom-zscore",
                        "rule": "zscore_vs_history",
                        "severity": "critical" if abs(z) >= 3 else "warning",
                        "title": "انحراف معنادار از میانگین تاریخی",
                        "detail": (
                            f"امتیاز استاندارد {round(z, 2)} "
                            f"(میانگین تاریخی {round(m, 2)}، انحراف معیار {round(s, 2)})"
                        ),
                    }
                )

        if len(values) >= 4:
            last3 = values[-3:]
            if hib is True and last3[0] > last3[1] > last3[2]:
                anomalies.append(
                    {
                        "id": "anom-consec-down",
                        "rule": "consecutive_decline",
                        "severity": "warning",
                        "title": "کاهش متوالی در سه دوره اخیر",
                        "detail": f"سه مقدار آخر: {last3[0]} ← {last3[1]} ← {last3[2]}",
                    }
                )
            if hib is False and last3[0] < last3[1] < last3[2]:
                anomalies.append(
                    {
                        "id": "anom-consec-up",
                        "rule": "consecutive_worsening_rise",
                        "severity": "warning",
                        "title": "افزایش متوالی نامطلوب در سه دوره اخیر",
                        "detail": f"سه مقدار آخر: {last3[0]} ← {last3[1]} ← {last3[2]}",
                    }
                )

    for dim, payload in (concentration or {}).items():
        top3 = payload.get("top3SharePercent")
        if top3 is not None and float(top3) >= 55:
            dim_fa = _DIM_FA.get(str(dim), str(dim))
            top_name = payload.get("topName") or "—"
            anomalies.append(
                {
                    "id": f"anom-conc-{dim}",
                    "rule": "high_concentration",
                    "severity": "warning",
                    "title": f"تمرکز بالای سهم در بعد «{dim_fa}»",
                    "detail": f"سهم سه مورد اول ≈ {top3}٪ · بالاترین: {top_name}",
                }
            )

    if changepoint and changepoint.get("detected"):
        direction = _DIR_FA.get(str(changepoint.get("direction") or ""), changepoint.get("direction") or "")
        anomalies.append(
            {
                "id": "anom-mean-shift",
                "rule": "mean_shift",
                "severity": "warning",
                "title": "جابه‌جایی میانگین در سری زمانی",
                "detail": (
                    f"حدود «{changepoint.get('label')}»: "
                    f"{changepoint.get('meanBefore')} ← {changepoint.get('meanAfter')}"
                    + (f" ({direction})" if direction else "")
                ),
            }
        )

    rank = {"critical": 0, "warning": 1, "info": 2}
    best: dict[str, dict[str, Any]] = {}
    for a in anomalies:
        prev = best.get(a["rule"])
        if prev is None or rank.get(a["severity"], 9) < rank.get(prev["severity"], 9):
            best[a["rule"]] = a
    return list(best.values())
