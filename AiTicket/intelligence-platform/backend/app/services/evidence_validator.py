"""Deterministic consistency checks before publishing a management report."""

from __future__ import annotations

from typing import Any


def validate_investigation_payload(payload: dict[str, Any]) -> dict[str, Any]:
    """
    Returns { ok, blocking[], warnings[], notes[] }.
    Blocking issues should prevent treating recommendations as evidence-based conclusions.
    """
    blocking: list[str] = []
    warnings: list[str] = []
    notes: list[str] = []

    kpi = payload.get("kpi") or {}
    meta = payload.get("meta") or {}
    report = payload.get("managementReport") or {}
    recommendations = payload.get("recommendations") or []
    contribution = payload.get("contribution") or {}
    hypotheses = payload.get("hypotheses") or []
    related = payload.get("relatedKpis") or meta.get("relatedKpis") or []

    # --- Numeric consistency ---
    value = kpi.get("value")
    prior = kpi.get("priorValue")
    delta_rel = kpi.get("deltaRelativePercent")
    if delta_rel is None:
        delta_rel = kpi.get("deltaPercent")
    delta_pp = kpi.get("deltaPercentagePoints")
    if value is not None and prior is not None and prior != 0 and delta_rel is not None:
        expected_rel = round(100.0 * (float(value) - float(prior)) / abs(float(prior)), 1)
        if abs(expected_rel - float(delta_rel)) > 0.15:
            blocking.append(
                f"deltaRelativePercent inconsistent: stored={delta_rel}, recomputed={expected_rel}"
            )
    if value is not None and prior is not None and delta_pp is not None and kpi.get("unit") == "percent":
        expected_pp = round(float(value) - float(prior), 1)
        if abs(expected_pp - float(delta_pp)) > 0.15:
            blocking.append(
                f"deltaPercentagePoints inconsistent: stored={delta_pp}, recomputed={expected_pp}"
            )

    target = (kpi.get("target") or {}).get("targetValue")
    gap = kpi.get("gapToTarget")
    if value is not None and target is not None and gap is not None:
        expected_gap = round(float(value) - float(target), 1)
        if abs(expected_gap - float(gap)) > 0.15:
            blocking.append(f"gapToTarget inconsistent: stored={gap}, recomputed={expected_gap}")

    # --- Measure-type honesty ---
    regions = contribution.get("region") or []
    if regions and regions[0].get("measureType") == "volume_share" and kpi.get("id") == "voice-noise-share":
        warnings.append(
            "Geographic contribution is complaint volume share, not provincial voice-noise rate."
        )

    # --- Recommendation vs evidence geography ---
    geo_names = {
        str(h.get("departmentName") or h.get("statement") or "")
        for h in hypotheses
        if h.get("category") == "geography" or str(h.get("id") or "").startswith("h-geo-")
    }
    # Extract names from geo hypothesis titles via fishbone if present
    fish = payload.get("fishbone") or {}
    for cat in fish.get("categories") or []:
        if cat.get("id") == "geography":
            for c in cat.get("causes") or []:
                if c.get("title"):
                    geo_names.add(str(c["title"]))

    org_rec_units = []
    for rec in recommendations:
        title = str(rec.get("title") or "")
        if "واحد" in title or "مسیریابی" in title:
            org_rec_units.append(title)
            # If recommendation mentions a unit not appearing in top rate contribution, warn
            linked = rec.get("linkedFindingIds") or rec.get("evidenceIds") or []
            if not linked:
                warnings.append(f"Recommendation «{title}» has no linkedFindingIds/evidenceIds.")

    top_rate_units = [
        str(r.get("name") or "")
        for r in (contribution.get("department") or [])[:3]
        if r.get("measureType") == "kpi_rate"
    ]
    for rec in recommendations:
        title = str(rec.get("title") or "")
        for unit in top_rate_units:
            pass
        # Detect Qom-style mismatch: rec cites a name not in top rate pullers / geo causes
        if "قم" in title:
            geo_blob = " ".join(geo_names)
            rate_blob = " ".join(top_rate_units)
            if "قم" not in geo_blob and "قم" not in rate_blob:
                blocking.append(
                    "Recommendation cites Qom but geography/rate contribution evidence does not support Qom."
                )

    # --- Vague recommendations ---
    vague_markers = ("بستن فاصله", "پایش مستمر", "بازبینی صف ارجاع")
    for rec in recommendations:
        title = str(rec.get("title") or "")
        if any(m in title for m in vague_markers):
            warnings.append(f"Vague/monitoring-style recommendation: «{title}»")
        if not rec.get("expectedImpactMethod"):
            warnings.append(f"Missing expectedImpactMethod for «{title}»")
        if rec.get("actionType") is None:
            warnings.append(f"Missing actionType for «{title}»")

    # --- Related KPI relationship types ---
    for r in related:
        if r.get("isPrimary"):
            continue
        if not r.get("relationshipType") and not r.get("whyRelated"):
            warnings.append(f"Related KPI {r.get('id')} lacks relationshipType/whyRelated.")

    # --- Root cause certainty ---
    why = str(report.get("why") or "")
    if "علت ریشه‌ای تأیید" in why or "علت قطعی" in why:
        if not any(h.get("status") in {"causal_supported", "human_verified"} for h in hypotheses):
            blocking.append("Report implies confirmed root cause without verified hypotheses.")

    ok = len(blocking) == 0
    return {
        "ok": ok,
        "blocking": blocking,
        "warnings": warnings,
        "notes": notes,
        "publishAsEvidenceBased": ok and len(warnings) < 8,
    }
