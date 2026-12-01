from __future__ import annotations

from dataclasses import dataclass
from typing import Literal


@dataclass(frozen=True)
class AgentContract:
    agent_id: str
    name: str
    role: str
    may_recommend: bool
    allowed_tools: tuple[str, ...]
    status: Literal["live", "partial", "hypotheses_only", "stubbed", "deferred"]


AGENT_CONTRACTS: dict[str, AgentContract] = {
    "chief": AgentContract(
        agent_id="chief",
        name="Chief AI Analyst",
        role="Coordinate specialists, plan investigation, merge evidence, publish management story",
        may_recommend=True,
        allowed_tools=(),
        status="live",
    ),
    "kpi": AgentContract(
        agent_id="kpi",
        name="KPI Performance Analyst",
        role="Monitor KPIs vs targets/history; quantify deviations; Pareto contribution",
        may_recommend=False,
        allowed_tools=(
            "get_target",
            "contribution",
            "voice_noise_contribution",
            "d1x_monthly_series",
            "d1x_subject_drill",
            "discover_related_kpis",
        ),
        status="live",
    ),
    "statistical": AgentContract(
        agent_id="statistical",
        name="Statistical Analyst",
        role="Changepoint, concentration, and rule-based anomaly signals on aggregates",
        may_recommend=False,
        allowed_tools=("detect_mean_shift_changepoint", "detect_kpi_anomalies"),
        status="partial",
    ),
    "process": AgentContract(
        agent_id="process",
        name="Process Analyst",
        role="Workflow delay concentrations from CookieFlow proxy",
        may_recommend=False,
        allowed_tools=("process_flow_delays", "case_level_process_association"),
        status="live",
    ),
    "root_cause": AgentContract(
        agent_id="root_cause",
        name="Root Cause Analyst",
        role="Generate hypotheses; refuse unsupported causation",
        may_recommend=False,
        allowed_tools=(),
        status="hypotheses_only",
    ),
    "causal": AgentContract(
        agent_id="causal",
        name="Causal Analyst",
        role="DoWhy/EconML after experiment design sign-off",
        may_recommend=False,
        allowed_tools=(),
        status="deferred",
    ),
    "text": AgentContract(
        agent_id="text",
        name="Text & Sentiment Analyst",
        role="NLP on permitted aggregates only",
        may_recommend=False,
        allowed_tools=(),
        status="stubbed",
    ),
    "improvement": AgentContract(
        agent_id="improvement",
        name="Improvement Analyst",
        role="Draft interventions with owners and success metrics (human approval)",
        may_recommend=True,
        allowed_tools=(),
        status="live",
    ),
    "evaluation": AgentContract(
        agent_id="evaluation",
        name="Evaluation Analyst",
        role="Learn: baseline vs post on completed actions",
        may_recommend=False,
        allowed_tools=("list_plans", "list_actions"),
        status="live",
    ),
}
