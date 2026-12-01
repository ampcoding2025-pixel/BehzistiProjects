from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Any, Literal

AgentStatus = Literal["completed", "skipped", "insufficient_data", "stubbed", "failed"]
EpistemicKind = Literal[
    "observation",
    "analytical_finding",
    "association",
    "hypothesis",
    "causal_supported",
    "human_verified",
    "rejected",
    "insufficient_evidence",
    "limitation",
    "recommendation",
]


@dataclass
class EvidenceItem:
    id: str
    kind: EpistemicKind
    claim: str
    support: str
    confidence: Literal["high", "medium", "low", "illustrative"] = "medium"
    agent: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class Finding:
    id: str
    type: EpistemicKind
    title: str
    detail: str
    agent: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class AgentResult:
    agent_id: str
    agent_name: str
    role: str
    status: AgentStatus
    summary: str
    findings: list[Finding] = field(default_factory=list)
    evidence: list[EvidenceItem] = field(default_factory=list)
    outputs: dict[str, Any] = field(default_factory=dict)
    decisions_made: list[str] = field(default_factory=list)
    needs_human_approval: list[str] = field(default_factory=list)
    next_agents_suggested: list[str] = field(default_factory=list)
    error: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "agentId": self.agent_id,
            "agentName": self.agent_name,
            "role": self.role,
            "status": self.status,
            "summary": self.summary,
            "findings": [f.to_dict() for f in self.findings],
            "evidence": [e.to_dict() for e in self.evidence],
            "outputs": self.outputs,
            "decisionsMade": self.decisions_made,
            "needsHumanApproval": self.needs_human_approval,
            "nextAgentsSuggested": self.next_agents_suggested,
            "error": self.error,
        }


@dataclass
class ManagementIntelligenceReport:
    """Management report sections A–J (backward-compatible flat fields retained)."""

    what_happened: str
    why: str
    evidence_summary: list[str]
    what_to_do: list[str]
    expected_impact: str
    follow_up: str
    actions_worked: str
    epistemic_status: dict[str, Any] = field(default_factory=dict)
    executive_summary: str = ""
    where: str = ""
    contribution: str = ""
    root_cause: str = ""
    unknowns: str = ""
    pdca: str = ""
    action_details: list[dict[str, Any]] = field(default_factory=list)
    sections: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "whatHappened": self.what_happened,
            "why": self.why,
            "evidence": self.evidence_summary,
            "whatToDo": self.what_to_do,
            "expectedImpact": self.expected_impact,
            "followUp": self.follow_up,
            "actionsWorked": self.actions_worked,
            "epistemicStatus": self.epistemic_status,
            "executiveSummary": self.executive_summary,
            "where": self.where,
            "contribution": self.contribution,
            "rootCause": self.root_cause,
            "unknowns": self.unknowns,
            "pdca": self.pdca,
            "actionDetails": self.action_details,
            "sections": self.sections,
        }


@dataclass
class InvestigationContext:
    kpi_id: str
    filt: Any
    use_llm: bool = True
    overview: dict[str, Any] = field(default_factory=dict)
    kpi: dict[str, Any] = field(default_factory=dict)
    agent_results: dict[str, AgentResult] = field(default_factory=dict)
    shared: dict[str, Any] = field(default_factory=dict)
    tools: Any = None  # ApprovedAnalyticalTools — injected by Chief only
    investigation_plan: list[str] = field(default_factory=list)
    structured_plan: dict[str, Any] = field(default_factory=dict)
