from __future__ import annotations

from typing import Any, Literal

from app.db.app_db import AppRepository
from app.didban.filters import PeriodFilter
from app.didban.repository import DidbanRepository
from app.services.changepoint import detect_mean_shift_changepoint

ContributionDim = Literal["region", "department", "subject"]
RateContributionDim = Literal["region", "department"]


class ApprovedAnalyticalTools:
    """
    Sole data-access facade for specialist agents.

    Chief constructs this once per request. Agents must not open SQL connections
    or invent queries outside these methods.
    """

    def __init__(self, repo: DidbanRepository, app_repo: AppRepository):
        self._repo = repo
        self._app = app_repo
        self.source = repo.source

    # --- KPI Performance Analyst ---
    def get_target(self, kpi_id: str) -> dict[str, Any] | None:
        return self._app.get_target(kpi_id)

    def contribution(
        self,
        filt: PeriodFilter,
        dimension: ContributionDim,
        *,
        subject_class_id: int = 1,
    ) -> list[dict[str, Any]]:
        return self._repo.contribution(filt, dimension, subject_class_id=subject_class_id)

    def voice_noise_contribution(
        self,
        filt: PeriodFilter,
        dimension: Literal["region", "department"],
        *,
        target_rate_pct: float | None = 15.0,
        top_n: int = 12,
    ) -> list[dict[str, Any]]:
        return self._repo.voice_noise_contribution(
            filt, dimension, target_rate_pct=target_rate_pct, top_n=top_n
        )

    def d1x_monthly_series(self, filt: PeriodFilter, *, months: int = 12) -> list[dict[str, Any]]:
        return self._repo.d1x_monthly_series(filt, months=months)

    def d1x_subject_drill(self, filt: PeriodFilter, *, top_n: int = 12) -> list[dict[str, Any]]:
        return self._repo.d1x_subject_drill(filt, top_n=top_n)

    # --- Process Analyst ---
    def process_flow_delays(self, filt: PeriodFilter, *, top_n: int = 10) -> dict[str, Any]:
        return self._repo.process_flow_delays(filt, top_n=top_n)

    def case_level_process_association(
        self,
        filt: PeriodFilter,
        *,
        top_n: int = 8,
    ) -> dict[str, Any]:
        """Voice (SubjectId=357) vs non-voice CookieFlow delay association — not causal."""
        return self._repo.voice_vs_nonvoice_process_association(filt, top_n=top_n)

    # --- Statistical Analyst ---
    def detect_mean_shift_changepoint(self, series: list[dict[str, Any]]) -> dict[str, Any]:
        return detect_mean_shift_changepoint(series)

    def detect_kpi_anomalies(
        self,
        kpi: dict[str, Any],
        *,
        series: list[dict[str, Any]] | None = None,
        concentration: dict[str, Any] | None = None,
        changepoint: dict[str, Any] | None = None,
    ) -> list[dict[str, Any]]:
        from app.services.anomaly import detect_kpi_anomalies

        return detect_kpi_anomalies(
            kpi,
            series=series,
            concentration=concentration,
            changepoint=changepoint,
        )

    # --- Semantic / dimensions ---
    def dimension_catalog(self, dimension: str, *, limit: int = 500) -> dict[str, Any]:
        return self._repo.dimension_catalog(dimension, limit=limit)

    def discover_related_kpis(
        self,
        primary_kpi_id: str,
        overview_kpis: list[dict[str, Any]],
        *,
        max_related: int = 6,
    ) -> list[dict[str, Any]]:
        """Rank sibling KPIs useful for diagnosing the primary KPI (root-cause context)."""
        from app.services.related_kpis import discover_related_kpis

        return discover_related_kpis(primary_kpi_id, overview_kpis, max_related=max_related)

    # --- Evaluation Analyst ---
    def list_plans(self, kpi_id: str | None = None) -> list[dict[str, Any]]:
        return self._app.list_plans(kpi_id)

    def list_actions(self, kpi_id: str | None = None) -> list[dict[str, Any]]:
        return self._app.list_actions(kpi_id)
