from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any

_REGISTRY_PATH = Path(__file__).with_name("kpi_registry.json")


@lru_cache(maxsize=1)
def load_registry() -> dict[str, Any]:
    return json.loads(_REGISTRY_PATH.read_text(encoding="utf-8"))


def list_kpi_defs() -> list[dict[str, Any]]:
    return list(load_registry().get("kpis") or [])


def get_kpi_def(kpi_id: str) -> dict[str, Any] | None:
    for row in list_kpi_defs():
        if row.get("id") == kpi_id:
            return row
    return None


def list_dimensions() -> list[dict[str, Any]]:
    return list(load_registry().get("dimensions") or [])


def default_targets_from_registry() -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for k in list_kpi_defs():
        if k.get("defaultTarget") is None:
            continue
        hib = k.get("higherIsBetter")
        out.append(
            {
                "kpi_id": k["id"],
                "label": k["label"],
                "target_value": float(k["defaultTarget"]),
                "unit": k.get("unit") or "percent",
                "higher_is_better": 1 if hib else 0,
                "notes": k.get("targetNotes") or "from semantic registry",
            }
        )
    return out


def kpi_metric_map() -> dict[str, str]:
    return {k["id"]: k["metricKey"] for k in list_kpi_defs() if k.get("metricKey")}


def related_kpi_ids(kpi_id: str) -> list[str]:
    """Primary KPI first, then registry-related siblings (same family)."""
    primary = get_kpi_def(kpi_id)
    if not primary:
        return [kpi_id]
    related = [str(x) for x in (primary.get("relatedKpis") or []) if x and str(x) != kpi_id]
    family = primary.get("family")
    if family:
        for row in list_kpi_defs():
            rid = str(row.get("id") or "")
            if not rid or rid == kpi_id or rid in related:
                continue
            if row.get("family") == family:
                related.append(rid)
    return [kpi_id, *related]


def preferred_chart_for(kpi_id: str) -> str:
    row = get_kpi_def(kpi_id) or {}
    return str(row.get("preferredChart") or "contribution")
