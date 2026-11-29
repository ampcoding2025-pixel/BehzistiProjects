from __future__ import annotations

from app.agents.base import BaseAgent
from app.agents.types import AgentResult, EvidenceItem, Finding, InvestigationContext


class TextAnalystAgent(BaseAgent):
    """Complaint/document NLP — deferred: MVP policy is aggregates-only (no case text to LLM)."""

    agent_id = "text"
    agent_name = "Text Analyst"
    role = "Find patterns in complaints and organizational documents"

    def run(self, ctx: InvestigationContext) -> AgentResult:
        findings = [
            Finding(
                id="text-stub",
                type="limitation",
                title="تحلیل متن فعال نیست",
                detail=(
                    "متن شکایت/پاسخ حاوی PII است و سیاست فعلی MVP فقط اعداد تجمیعی را مجاز می‌داند. "
                    "NLP خصوصی روی متن در فاز بعد (با redaction) قابل افزودن است."
                ),
                agent=self.agent_id,
            )
        ]
        evidence = [
            EvidenceItem(
                id="ev-text-policy",
                kind="limitation",
                claim="Case text not analyzed in MVP",
                support="Aggregates-only privacy policy",
                confidence="high",
                agent=self.agent_id,
            )
        ]
        ctx.shared["text"] = {"enabled": False, "reason": "pii_aggregates_only_policy"}
        return AgentResult(
            agent_id=self.agent_id,
            agent_name=self.agent_name,
            role=self.role,
            status="stubbed",
            summary="Text Analyst به‌خاطر سیاست PII/aggregates-only اجرا نشد.",
            findings=findings,
            evidence=evidence,
            outputs={"enabled": False},
            decisions_made=["skip_text_nlp"],
            needs_human_approval=["approve_private_nlp_on_redacted_text"],
            next_agents_suggested=["improvement"],
        )
