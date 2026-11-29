from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

PeriodKey = Literal["1m", "30d", "90d", "ytd", "all"]


class FilterParams(BaseModel):
    period: PeriodKey = "1m"
    from_date: str | None = Field(default=None, alias="from")
    to_date: str | None = Field(default=None, alias="to")
    subject_class_id: int | None = Field(default=None, alias="subjectClassId")
    channel_id: int | None = Field(default=None, alias="channelId")
    region_id: int | None = Field(default=None, alias="regionId")
    subject_group_id: int | None = Field(default=None, alias="subjectGroupId")
    department_id: int | None = Field(default=None, alias="departmentId")
    subject_id: int | None = Field(default=None, alias="subjectId")

    model_config = {"populate_by_name": True}


class InvestigateRequest(BaseModel):
    kpi_id: str = Field(alias="kpiId")
    period: PeriodKey = "1m"
    from_date: str | None = Field(default=None, alias="from")
    to_date: str | None = Field(default=None, alias="to")
    subject_class_id: int | None = Field(default=None, alias="subjectClassId")
    channel_id: int | None = Field(default=None, alias="channelId")
    region_id: int | None = Field(default=None, alias="regionId")
    subject_group_id: int | None = Field(default=None, alias="subjectGroupId")
    department_id: int | None = Field(default=None, alias="departmentId")
    subject_id: int | None = Field(default=None, alias="subjectId")
    use_llm: bool = Field(default=True, alias="useLlm")
    persist: bool = True

    model_config = {"populate_by_name": True}


class PlanCreate(BaseModel):
    kpi_id: str = Field(alias="kpiId")
    title: str
    investigation_id: str | None = Field(default=None, alias="investigationId")
    target_value: float | None = Field(default=None, alias="targetValue")
    target_unit: str | None = Field(default=None, alias="targetUnit")
    owner: str | None = None
    due_date: str | None = Field(default=None, alias="dueDate")
    expected_result: str | None = Field(default=None, alias="expectedResult")
    status: str = "draft"

    model_config = {"populate_by_name": True}


class ActionCreate(BaseModel):
    kpi_id: str = Field(alias="kpiId")
    title: str
    investigation_id: str | None = Field(default=None, alias="investigationId")
    plan_id: str | None = Field(default=None, alias="planId")
    owner: str | None = None
    due_date: str | None = Field(default=None, alias="dueDate")
    status: str = "proposed"
    notes: str | None = None
    baseline_value: float | None = Field(default=None, alias="baselineValue")

    model_config = {"populate_by_name": True}


class ActionComplete(BaseModel):
    post_value: float | None = Field(default=None, alias="postValue")
    notes: str | None = None

    model_config = {"populate_by_name": True}


class TargetUpsert(BaseModel):
    kpi_id: str = Field(alias="kpiId")
    label: str | None = None
    target_value: float = Field(alias="targetValue")
    unit: str = "percent"
    higher_is_better: bool = Field(default=True, alias="higherIsBetter")
    notes: str | None = None
    source: str = "manual"

    model_config = {"populate_by_name": True}


class AutonomousScanRequest(BaseModel):
    period: PeriodKey = "1m"
    from_date: str | None = Field(default=None, alias="from")
    to_date: str | None = Field(default=None, alias="to")
    subject_class_id: int | None = Field(default=None, alias="subjectClassId")
    channel_id: int | None = Field(default=None, alias="channelId")
    region_id: int | None = Field(default=None, alias="regionId")
    subject_group_id: int | None = Field(default=None, alias="subjectGroupId")
    department_id: int | None = Field(default=None, alias="departmentId")
    subject_id: int | None = Field(default=None, alias="subjectId")
    auto_investigate: bool = Field(default=False, alias="autoInvestigate")
    use_llm: bool = Field(default=False, alias="useLlm")
    max_investigations: int = Field(default=3, ge=0, le=10, alias="maxInvestigations")
    persist: bool = True

    model_config = {"populate_by_name": True}


class FishboneUpsert(BaseModel):
    investigation_id: str | None = Field(default=None, alias="investigationId")
    kpi_id: str | None = Field(default=None, alias="kpiId")
    problem: str
    categories: list[dict[str, Any]]
    epistemic_note: str | None = Field(default=None, alias="epistemicNote")

    model_config = {"populate_by_name": True}


def filter_from_params(p: FilterParams | InvestigateRequest) -> Any:
    from datetime import date

    from app.didban.filters import PeriodFilter

    def parse(d: str | None) -> date | None:
        if not d:
            return None
        return date.fromisoformat(d[:10])

    return PeriodFilter(
        period=p.period,
        from_date=parse(p.from_date),
        to_date=parse(p.to_date),
        subject_class_id=p.subject_class_id,
        channel_id=p.channel_id,
        region_id=p.region_id,
        subject_group_id=p.subject_group_id,
        department_id=p.department_id,
        subject_id=getattr(p, "subject_id", None),
    )
