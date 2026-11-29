from __future__ import annotations

from typing import Any


def detect_mean_shift_changepoint(
    series: list[dict[str, Any]],
    *,
    value_key: str = "value",
    label_key: str = "label",
    min_segment: int = 2,
) -> dict[str, Any]:
    """
    Simple offline change-point on a univariate series.

    Method: maximize absolute difference of left/right means (PELT-like single break).
    This is an association/timing signal — not a causal claim.
    """
    values = [float(p[value_key]) for p in series if p.get(value_key) is not None]
    labels = [str(p[label_key]) for p in series if p.get(value_key) is not None]
    n = len(values)
    if n < min_segment * 2:
        return {
            "detected": False,
            "method": "mean_shift_single_break",
            "reason": "series_too_short",
            "points": n,
        }

    best_i = None
    best_score = -1.0
    best_left = 0.0
    best_right = 0.0
    for i in range(min_segment, n - min_segment + 1):
        left = values[:i]
        right = values[i:]
        lm = sum(left) / len(left)
        rm = sum(right) / len(right)
        score = abs(rm - lm)
        if score > best_score:
            best_score = score
            best_i = i
            best_left = lm
            best_right = rm

    assert best_i is not None
    # Relative magnitude vs overall mean — filter noise
    overall = sum(values) / n
    relative = (best_score / abs(overall)) if overall else best_score
    significant = best_score >= 1.0 and relative >= 0.08

    return {
        "detected": significant,
        "method": "mean_shift_single_break",
        "index": best_i,
        "label": labels[best_i],
        "previousLabel": labels[best_i - 1],
        "meanBefore": round(best_left, 2),
        "meanAfter": round(best_right, 2),
        "absoluteShift": round(best_score, 2),
        "relativeShift": round(relative, 3),
        "direction": "up" if best_right > best_left else "down",
        "points": n,
        "caveat": "Change-point marks a timing association in aggregates, not a proven organizational cause.",
    }
