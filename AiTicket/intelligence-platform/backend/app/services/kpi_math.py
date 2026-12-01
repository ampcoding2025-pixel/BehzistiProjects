"""Deterministic KPI math — never leave percentage vs percentage-point to the LLM."""

from __future__ import annotations

from typing import Any, Literal


ChangeKind = Literal["relative_percent", "percentage_points", "absolute"]


def safe_pct(num: float | int | None, den: float | int | None, *, digits: int = 1) -> float | None:
    if den is None or num is None or float(den) == 0:
        return None
    return round(100.0 * float(num) / float(den), digits)


def relative_percent_change(curr: float | None, prior: float | None, *, digits: int = 1) -> float | None:
    """(curr - prior) / |prior| × 100 — relative percent change."""
    if curr is None or prior is None:
        return None
    if prior == 0:
        return None if curr == 0 else 100.0
    return round(100.0 * (curr - prior) / abs(prior), digits)


def absolute_change(curr: float | None, prior: float | None, *, digits: int = 1) -> float | None:
    """curr - prior (percentage points when unit is percent)."""
    if curr is None or prior is None:
        return None
    return round(float(curr) - float(prior), digits)


def target_gap(value: float | None, target: float | None, *, digits: int = 1) -> float | None:
    if value is None or target is None:
        return None
    return round(float(value) - float(target), digits)


def relative_gap_to_target(
    value: float | None,
    target: float | None,
    *,
    digits: int = 1,
) -> float | None:
    """(value - target) / |target| × 100 — relative excess/shortfall vs target."""
    if value is None or target is None or float(target) == 0:
        return None
    return round(100.0 * (float(value) - float(target)) / abs(float(target)), digits)


def misses_target(
    value: float | None,
    target: float | None,
    *,
    higher_is_better: bool | None,
) -> bool | None:
    gap = target_gap(value, target)
    if gap is None or higher_is_better is None:
        return None
    return gap < 0 if higher_is_better else gap > 0


def trend_worsening(
    delta_points_or_rel: float | None,
    *,
    higher_is_better: bool | None,
    kind: ChangeKind = "relative_percent",
) -> bool | None:
    """Whether a signed change is unfavorable given KPI direction."""
    if delta_points_or_rel is None or higher_is_better is None:
        return None
    d = float(delta_points_or_rel)
    if higher_is_better:
        return d < 0
    return d > 0


def contribution_to_rate_deviation(
    *,
    unit_num: float,
    unit_den: float,
    national_num: float,
    national_den: float,
    target_rate_pct: float | None = None,
) -> dict[str, Any]:
    """
    Rate contribution helpers for KPIs of form 100*num/den.

    - volume_share_pct: unit_den / national_den
    - unit_rate_pct: 100*unit_num/unit_den
    - national_rate_pct: 100*national_num/national_den
    - additive contribution of unit to national rate (Kitagawa-style share of rate):
      (unit_num/national_den)*100  — absolute contribution of unit numerator to national rate
    - deviation_pull: how much this unit pulls national rate above/below target when target given
      ≈ (unit_rate - target) * (unit_den / national_den)
    """
    national_rate = safe_pct(national_num, national_den)
    unit_rate = safe_pct(unit_num, unit_den)
    volume_share = safe_pct(unit_den, national_den)
    abs_contrib_to_national_rate = (
        round(100.0 * float(unit_num) / float(national_den), 2) if national_den else None
    )
    deviation_pull = None
    if target_rate_pct is not None and unit_rate is not None and national_den and unit_den:
        deviation_pull = round(
            (float(unit_rate) - float(target_rate_pct)) * (float(unit_den) / float(national_den)),
            2,
        )
    return {
        "unitNumerator": int(unit_num),
        "unitDenominator": int(unit_den),
        "unitRatePct": unit_rate,
        "nationalRatePct": national_rate,
        "volumeSharePct": volume_share,
        "absoluteContributionToNationalRatePct": abs_contrib_to_national_rate,
        "deviationPullVsTargetPp": deviation_pull,
    }


def build_kpi_observation(
    *,
    kpi_id: str,
    label: str,
    unit: str,
    value: float | None,
    prior_value: float | None,
    target_value: float | None,
    higher_is_better: bool | None,
    numerator: float | int | None,
    denominator: float | int | None,
    formula: str | None,
    period_label: str | None,
    scope: str = "national-hq",
    source: str = "didban",
) -> dict[str, Any]:
    gap = target_gap(value, target_value)
    return {
        "kpiId": kpi_id,
        "label": label,
        "officialDefinition": formula,
        "formula": formula,
        "numerator": numerator,
        "denominator": denominator,
        "value": value,
        "unit": unit,
        "higherIsBetter": higher_is_better,
        "target": target_value,
        "gapToTargetPp": gap,
        "relativeGapToTargetPct": relative_gap_to_target(value, target_value),
        "priorValue": prior_value,
        "deltaPercentagePoints": absolute_change(value, prior_value) if unit == "percent" else absolute_change(value, prior_value),
        "deltaRelativePercent": relative_percent_change(value, prior_value),
        "missesTarget": misses_target(value, target_value, higher_is_better=higher_is_better),
        "periodLabel": period_label,
        "scope": scope,
        "source": source,
        "dataQuality": "ok" if value is not None and (denominator is None or float(denominator) > 0) else "insufficient",
    }
