from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query

from app.agents.contracts import AGENT_CONTRACTS
from app.agents.orchestrator import ChiefOrchestrator
from app.api.schemas import (
    ActionComplete,
    ActionCreate,
    AutonomousScanRequest,
    FilterParams,
    FishboneUpsert,
    InvestigateRequest,
    PlanCreate,
    TargetUpsert,
    filter_from_params,
)
from app.config import Settings, get_settings
from app.db.app_db import AppRepository
from app.didban.connection import probe_didban
from app.didban.repository import DidbanRepository
from app.services.narrative import NarrativeService

router = APIRouter()


def _persist_agent_fishbone(app_repo: AppRepository, investigation_id: str, result: dict) -> None:
    """Save agent-built Ishikawa into fishbone_diagrams (real categories/causes from investigation)."""
    fb = result.get("fishbone") or {}
    categories_in = fb.get("categories") or []
    if not investigation_id or not categories_in:
        return
    categories = []
    for cat in categories_in:
        causes = []
        for cause in cat.get("causes") or []:
            causes.append(
                {
                    "id": cause.get("id"),
                    "text": cause.get("title") or cause.get("statement"),
                    "status": cause.get("status") or "hypothesis",
                    "evidence": cause.get("statement"),
                    "strength": cause.get("strength"),
                    "sourceAgent": "root_cause",
                    "linkedFindingIds": cause.get("evidenceRefs") or [],
                    "departmentId": cause.get("departmentId"),
                    "departmentName": cause.get("departmentName"),
                }
            )
        if not causes:
            continue
        categories.append(
            {
                "id": cat.get("id"),
                "name": cat.get("label") or cat.get("name") or cat.get("id"),
                "description": cat.get("description"),
                "causes": causes,
            }
        )
    if not categories:
        return
    effect = fb.get("effect") or {}
    app_repo.upsert_fishbone(
        {
            "investigation_id": investigation_id,
            "kpi_id": (result.get("kpi") or {}).get("id") or effect.get("kpiId"),
            "problem": effect.get("detail") or effect.get("label") or "انحراف شاخص",
            "categories": categories,
            "epistemic_note": fb.get("epistemicNote"),
        }
    )


def get_app_repo(settings: Settings = Depends(get_settings)) -> AppRepository:
    return AppRepository(settings)


def get_orchestrator(
    settings: Settings = Depends(get_settings),
    app_repo: AppRepository = Depends(get_app_repo),
) -> ChiefOrchestrator:
    return ChiefOrchestrator(
        DidbanRepository(settings),
        app_repo,
        NarrativeService(settings),
    )


@router.get("/health")
def health(settings: Settings = Depends(get_settings)):
    didban = probe_didban(settings)
    return {
        "ok": True,
        "service": "aiticket-intelligence-api",
        "didban": didban,
        "llmConfigured": settings.llm_configured,
        "appDb": settings.app_db_path,
        "orchestrator": "ChiefAIAnalyst",
        "governance": {
            "hierarchical": True,
            "approvedToolsOnly": True,
            "specialistsQueryDbIndependently": False,
        },
        "agents": [c.agent_id for c in AGENT_CONTRACTS.values() if c.agent_id != "chief"],
    }


@router.get("/v1/kpis/overview")
def kpi_overview(
    period: str = Query("1m"),
    from_: str | None = Query(None, alias="from"),
    to: str | None = Query(None),
    subjectClassId: int | None = None,
    channelId: int | None = None,
    regionId: int | None = None,
    subjectGroupId: int | None = None,
    departmentId: int | None = None,
    persistSnapshot: bool = Query(False),
    orchestrator: ChiefOrchestrator = Depends(get_orchestrator),
):
    params = FilterParams.model_validate(
        {
            "period": period,
            "from": from_,
            "to": to,
            "subjectClassId": subjectClassId,
            "channelId": channelId,
            "regionId": regionId,
            "subjectGroupId": subjectGroupId,
            "departmentId": departmentId,
        }
    )
    return orchestrator.overview(
        filter_from_params(params),
        persist_snapshot=persistSnapshot,
        trigger="overview",
    )


@router.get("/v1/semantic/kpis")
def semantic_kpis():
    from app.semantic.kpi_registry import load_registry

    return load_registry()


@router.get("/v1/semantic/dimensions")
def semantic_dimensions_meta():
    from app.semantic.kpi_registry import list_dimensions, load_registry

    reg = load_registry()
    return {
        "version": reg.get("version"),
        "dimensions": list_dimensions(),
        "catalogEndpoint": "/v1/semantic/dimensions/{dimension}",
    }


@router.get("/v1/semantic/dimensions/{dimension}")
def semantic_dimension_catalog(
    dimension: str,
    limit: int = Query(500, ge=1, le=2000),
    orchestrator: ChiefOrchestrator = Depends(get_orchestrator),
):
    try:
        return orchestrator.tools.dimension_catalog(dimension, limit=limit)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=f"Didban dimension catalog failed: {exc}") from exc


@router.get("/v1/kpi-snapshots")
def list_kpi_snapshots(
    limit: int = Query(30, ge=1, le=200),
    app_repo: AppRepository = Depends(get_app_repo),
):
    return {"items": app_repo.list_kpi_snapshots(limit)}


@router.get("/v1/kpi-snapshots/{snapshot_id}")
def get_kpi_snapshot(snapshot_id: str, app_repo: AppRepository = Depends(get_app_repo)):
    row = app_repo.get_kpi_snapshot(snapshot_id)
    if not row:
        raise HTTPException(status_code=404, detail="Snapshot not found")
    return row


@router.post("/v1/kpi-snapshots/capture")
def capture_kpi_snapshot(
    period: str = Query("1m"),
    orchestrator: ChiefOrchestrator = Depends(get_orchestrator),
):
    params = FilterParams.model_validate({"period": period})
    overview = orchestrator.overview(
        filter_from_params(params),
        persist_snapshot=True,
        trigger="manual_capture",
    )
    return {
        "snapshotId": overview.get("snapshotId"),
        "periodLabel": (overview.get("meta") or {}).get("periodLabel"),
        "kpis": overview.get("kpis"),
    }


@router.post("/v1/investigate")
def investigate(
    body: InvestigateRequest,
    orchestrator: ChiefOrchestrator = Depends(get_orchestrator),
    app_repo: AppRepository = Depends(get_app_repo),
):
    try:
        result = orchestrator.investigate(body.kpi_id, filter_from_params(body), use_llm=body.use_llm)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    if body.persist:
        investigation_id = app_repo.save_investigation(
            kpi_id=body.kpi_id,
            period_label=result["meta"]["periodLabel"],
            filters=body.model_dump(by_alias=True),
            payload=result,
            narrative_text=(result.get("narrative") or {}).get("text"),
        )
        try:
            _persist_agent_fishbone(app_repo, investigation_id, result)
        except Exception:  # noqa: BLE001
            pass
        result = {
            **result,
            "investigationId": investigation_id,
            "persistedHypotheses": len(result.get("hypotheses") or []),
            "persistedEvidence": len(result.get("evidence") or []),
        }
    return result


@router.post("/v1/autonomous/scan")
def autonomous_scan(
    body: AutonomousScanRequest,
    orchestrator: ChiefOrchestrator = Depends(get_orchestrator),
    app_repo: AppRepository = Depends(get_app_repo),
):
    """Autonomous Analyst: Detect KPI deviations; optionally launch investigations."""
    filt = filter_from_params(body)
    result = orchestrator.autonomous_scan(
        filt,
        auto_investigate=body.auto_investigate,
        use_llm=body.use_llm,
        max_investigations=body.max_investigations,
    )
    slim_investigations = []
    for item in result.get("investigations") or []:
        full = item.get("result")
        investigation_id = item.get("investigationId")
        if body.persist and full:
            try:
                investigation_id = app_repo.save_investigation(
                    kpi_id=item["kpiId"],
                    period_label=full["meta"]["periodLabel"],
                    filters=body.model_dump(by_alias=True),
                    payload=full,
                    narrative_text=(full.get("narrative") or {}).get("text"),
                )
                _persist_agent_fishbone(app_repo, investigation_id, full)
            except Exception as exc:  # noqa: BLE001
                result.setdefault("errors", []).append(
                    {"kpiId": item["kpiId"], "error": f"persist: {exc}"}
                )
        slim_investigations.append(
            {
                "kpiId": item["kpiId"],
                "severity": item.get("severity"),
                "investigationId": investigation_id,
                "managementReport": item.get("managementReport"),
                "findingsCount": item.get("findingsCount"),
                "methodsUsed": item.get("methodsUsed"),
            }
        )
    result["investigations"] = slim_investigations
    return result


@router.get("/v1/agents")
def list_agents():
    return {
        "orchestrator": "ChiefAIAnalyst",
        "design": {
            "hierarchical": True,
            "approvedToolsOnly": True,
            "specialistsQueryDbIndependently": False,
            "contractsDoc": "docs/02-agent-contracts.md",
        },
        "agents": [
            {
                "id": c.agent_id,
                "name": c.name,
                "status": c.status,
                "role": c.role,
                "mayRecommend": c.may_recommend,
                "allowedTools": list(c.allowed_tools),
            }
            for c in AGENT_CONTRACTS.values()
        ],
    }


@router.get("/v1/investigations")
def list_investigations(app_repo: AppRepository = Depends(get_app_repo)):
    return {"items": app_repo.list_investigations()}

@router.get("/v1/investigations/{investigation_id}")
def get_investigation(investigation_id: str, app_repo: AppRepository = Depends(get_app_repo)):
    row = app_repo.get_investigation(investigation_id)
    if not row:
        raise HTTPException(status_code=404, detail="Investigation not found")
    return row


@router.get("/v1/fishbone")
def get_fishbone(
    investigationId: str = Query(...),
    app_repo: AppRepository = Depends(get_app_repo),
):
    row = app_repo.get_fishbone_by_investigation(investigationId)
    if not row:
        raise HTTPException(status_code=404, detail="Fishbone not found")
    return row


@router.put("/v1/fishbone")
def upsert_fishbone(body: FishboneUpsert, app_repo: AppRepository = Depends(get_app_repo)):
    return app_repo.upsert_fishbone(body.model_dump(by_alias=False))


@router.post("/v1/pdca/plans")
def create_plan(body: PlanCreate, app_repo: AppRepository = Depends(get_app_repo)):
    return app_repo.create_plan(body.model_dump(by_alias=False))


@router.get("/v1/pdca/plans")
def list_plans(kpiId: str | None = None, app_repo: AppRepository = Depends(get_app_repo)):
    return {"items": app_repo.list_plans(kpiId)}


@router.post("/v1/pdca/actions")
def create_action(
    body: ActionCreate,
    app_repo: AppRepository = Depends(get_app_repo),
    orchestrator: ChiefOrchestrator = Depends(get_orchestrator),
):
    payload = body.model_dump(by_alias=False)
    # Auto-capture baseline from current KPI actual if not provided
    if payload.get("baseline_value") is None:
        try:
            overview = orchestrator.overview(filter_from_params(FilterParams()))
            kpi = next((k for k in overview["kpis"] if k["id"] == payload["kpi_id"]), None)
            if kpi and kpi.get("value") is not None:
                payload["baseline_value"] = float(kpi["value"])
        except Exception:  # noqa: BLE001
            pass
    return app_repo.create_action(payload)


@router.post("/v1/pdca/actions/{action_id}/complete")
def complete_action(
    action_id: str,
    body: ActionComplete,
    app_repo: AppRepository = Depends(get_app_repo),
    orchestrator: ChiefOrchestrator = Depends(get_orchestrator),
):
    post_value = body.post_value
    if post_value is None:
        # Capture current KPI as post measurement
        row = next((a for a in app_repo.list_actions() if a["id"] == action_id), None)
        if not row:
            raise HTTPException(status_code=404, detail="Action not found")
        try:
            overview = orchestrator.overview(filter_from_params(FilterParams()))
            kpi = next((k for k in overview["kpis"] if k["id"] == row["kpi_id"]), None)
            if kpi and kpi.get("value") is not None:
                post_value = float(kpi["value"])
        except Exception:  # noqa: BLE001
            post_value = None
    updated = app_repo.complete_action(action_id, post_value=post_value, notes=body.notes)
    if not updated:
        raise HTTPException(status_code=404, detail="Action not found")
    return updated


@router.get("/v1/pdca/actions")
def list_actions(kpiId: str | None = None, app_repo: AppRepository = Depends(get_app_repo)):
    return {"items": app_repo.list_actions(kpiId)}


@router.get("/v1/kpi-targets")
def list_targets(app_repo: AppRepository = Depends(get_app_repo)):
    return {"items": app_repo.list_targets()}


@router.put("/v1/kpi-targets")
def upsert_target(body: TargetUpsert, app_repo: AppRepository = Depends(get_app_repo)):
    return app_repo.upsert_target(body.model_dump(by_alias=False))
