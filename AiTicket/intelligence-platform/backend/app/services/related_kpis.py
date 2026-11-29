"""Agentic discovery of KPIs that help explain / diagnose a primary KPI."""

from __future__ import annotations

from typing import Any

from app.semantic.kpi_registry import get_kpi_def, list_kpi_defs, preferred_chart_for, related_kpi_ids


# Explicit diagnostic edges used when agents reason about root cause.
# "A → B" means B helps explain or diagnose A.
DIAGNOSTIC_EDGES: dict[str, list[str]] = {
    "d1-complaint-ex-voice": ["d1-complaint", "voice-noise-share", "total-complaints", "complaint-share"],
    "d1-complaint": ["d1-complaint-ex-voice", "voice-noise-share", "total-complaints", "complaint-share"],
    "voice-noise-share": ["d1-complaint", "d1-complaint-ex-voice", "total-complaints"],
    "complaint-share": ["total-complaints", "total-requests"],
    "total-complaints": ["total-requests", "complaint-share", "voice-noise-share"],
    "total-requests": ["total-complaints", "complaint-share"],
}

REASON_FA = {
    "family": "هم‌خانواده در رجیستری معنایی",
    "registry_link": "لینک صریح relatedKpis در رجیستری",
    "diagnostic_edge": "یال تشخیصی برای ریشه‌یابی",
    "both_miss_target": "هر دو از هدف رسمی فاصله دارند",
    "co_adverse_delta": "هر دو در دوره قبل هم‌جهت نامطلوب حرکت کرده‌اند",
    "primary": "شاخص اصلی تحقیق",
}


def _overview_map(overview_kpis: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    return {str(k.get("id")): k for k in overview_kpis if k.get("id")}


def _adverse_delta(kpi: dict[str, Any]) -> bool:
    delta = kpi.get("deltaPercent")
    if delta is None:
        return False
    hib = kpi.get("higherIsBetter")
    if hib is None:
        row = get_kpi_def(str(kpi.get("id") or "")) or {}
        hib = row.get("higherIsBetter")
    try:
        d = float(delta)
    except (TypeError, ValueError):
        return False
    if hib is True:
        return d < -3
    if hib is False:
        return d > 3
    return abs(d) >= 5


def discover_related_kpis(
    primary_id: str,
    overview_kpis: list[dict[str, Any]],
    *,
    max_related: int = 6,
) -> list[dict[str, Any]]:
    """
    Rank KPIs that an analyst should inspect with the primary KPI for root cause.

    Returns primary first, then scored siblings with Persian whyRelated reasons.
    """
    by_id = _overview_map(overview_kpis)
    primary_row = by_id.get(primary_id) or {}
    primary_def = get_kpi_def(primary_id) or {}

    candidates: dict[str, dict[str, Any]] = {}

    def touch(kid: str, reason_key: str, score: float) -> None:
        if not kid:
            return
        row = by_id.get(kid)
        kdef = get_kpi_def(kid) or {}
        label = (row or {}).get("label") or kdef.get("label") or kid
        entry = candidates.get(kid)
        if entry is None:
            entry = {
                "id": kid,
                "label": label,
                "unit": (row or {}).get("unit") or kdef.get("unit"),
                "value": (row or {}).get("value"),
                "priorValue": (row or {}).get("priorValue"),
                "deltaPercent": (row or {}).get("deltaPercent"),
                "gapToTarget": (row or {}).get("gapToTarget"),
                "missesTarget": (row or {}).get("missesTarget"),
                "tone": (row or {}).get("tone") or kdef.get("tone"),
                "family": kdef.get("family") or primary_def.get("family"),
                "preferredChart": preferred_chart_for(kid),
                "isPrimary": kid == primary_id,
                "score": 0.0,
                "whyRelated": [],
                "whyRelatedKeys": [],
            }
            candidates[kid] = entry
        if reason_key not in entry["whyRelatedKeys"]:
            entry["whyRelatedKeys"].append(reason_key)
            entry["whyRelated"].append(REASON_FA.get(reason_key, reason_key))
        entry["score"] = float(entry["score"]) + score

    # Always include primary
    touch(primary_id, "primary", 100)

    # Registry family / explicit links
    for rid in related_kpi_ids(primary_id):
        if rid == primary_id:
            continue
        touch(rid, "registry_link", 40)
        if (get_kpi_def(rid) or {}).get("family") == primary_def.get("family"):
            touch(rid, "family", 25)

    # Diagnostic graph edges
    for rid in DIAGNOSTIC_EDGES.get(primary_id, []):
        touch(rid, "diagnostic_edge", 35)

    # Also pull reverse edges (who points to primary)
    for src, targets in DIAGNOSTIC_EDGES.items():
        if primary_id in targets:
            touch(src, "diagnostic_edge", 20)

    # Same-family sweep
    family = primary_def.get("family")
    if family:
        for row in list_kpi_defs():
            rid = str(row.get("id") or "")
            if rid and rid != primary_id and row.get("family") == family:
                touch(rid, "family", 15)

    # Behavioral co-signals from overview
    for kid, row in by_id.items():
        if kid == primary_id:
            continue
        if row.get("missesTarget") and primary_row.get("missesTarget"):
            touch(kid, "both_miss_target", 30)
        if _adverse_delta(primary_row) and _adverse_delta(row):
            # Prefer same family for co-movement score
            same_family = (get_kpi_def(kid) or {}).get("family") == family
            touch(kid, "co_adverse_delta", 28 if same_family else 12)

    ranked = sorted(
        candidates.values(),
        key=lambda r: (0 if r["isPrimary"] else 1, -float(r["score"]), str(r["label"])),
    )

    # Keep primary + top related
    primary = [r for r in ranked if r["isPrimary"]]
    others = [r for r in ranked if not r["isPrimary"]][: max(0, max_related - 1)]
    out = primary + others
    for row in out:
        row.pop("whyRelatedKeys", None)
        row["score"] = round(float(row["score"]), 1)
    return out
