from __future__ import annotations

from abc import ABC, abstractmethod

from app.agents.types import AgentResult, InvestigationContext


class BaseAgent(ABC):
    agent_id: str
    agent_name: str
    role: str

    @abstractmethod
    def run(self, ctx: InvestigationContext) -> AgentResult:
        raise NotImplementedError
