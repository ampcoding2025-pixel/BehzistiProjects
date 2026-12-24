# Chapter 5 — Enabling Tool Use and Planning in Agents

## Book principles applied

The chapter explains tool/function calling, tool selection and execution, planning, and the integration of plans with tools. A safe implementation must define narrow tool contracts, validate inputs and outputs, and control actions—especially where an action can affect a person or official record.

## Project assessment — Mostly not implemented, by design

The Copilot SDK session is created with `tools: { availableTools: [] }`; Ollama and OpenAI-compatible requests receive a system prompt and retrieved context, not callable application tools. The application does have deterministic server-side functions for retrieval, provider configuration, human handoff, and operator routing, but the model does not choose or invoke them. There is no task planner or multi-step agent plan.

This is a defensible current design for a support bot. A model should not receive broad database or operational access merely to meet an “agentic AI” label. The strongest useful next step, if required by user needs, is a small allowlist of read-only lookups into approved knowledge.

## Where agentic AI can help

An agent could select among read-only approved circular/service-information lookups, request clarification, or suggest an operator/team. The app should execute policy checks deterministically and require a human for consequential case-specific actions.

## Prioritized tasks

- **P0 — Keep write-capable or case-changing tools unavailable to the model.** Preserve this restriction unless a separately approved workflow introduces explicit authorization and human confirmation.
- **P1 — Define a tool risk/contract register** before exposing any tool: purpose, schema, permitted callers, source authority, data returned, timeout, failure behavior, audit event, and approval requirement.
- **P2 — If useful, implement one read-only knowledge lookup** with strict input validation, app/role scoping, bounded results, source/version metadata, timeouts, and explicit abstention on failure.
- **P2 — Add tool-use tests** for invalid input, no result, stale content, timeout, prompt injection in retrieved text, and unauthorized scope.
- **P3 — Add planning only for validated multi-step workflows.** Use a bounded deterministic state machine or constrained plan representation; do not rely on free-form LLM plans for high-impact decisions.

## Evidence

- [src/lib/ai-provider.ts](../../src/lib/ai-provider.ts) — Copilot tool list is empty; prompts receive retrieved context.
- [src/lib/ollama.ts](../../src/lib/ollama.ts), [src/lib/openai-compatible.ts](../../src/lib/openai-compatible.ts) — direct generation requests without tool execution.
- [src/app/api/chat/route.ts](../../src/app/api/chat/route.ts) — deterministic server-side orchestration.
- [src/app/api/handoff/route.ts](../../src/app/api/handoff/route.ts) — handoff actions are app routes, not model tools.

## Companion-repository comparison

The [Chapter 5 notebook](https://github.com/PacktPublishing/Building-Agentic-AI-Systems/blob/43259fcb1c2321869a7e2bfa94c17418e4b10f0b/Chapter05/Chapter_05.ipynb) demonstrates HTN-style travel planning and tool wiring with CrewAI, AutoGen, and LangGraph, including a LangGraph tool node and optional in-memory checkpointing. These examples confirm that planning and tools are explicit capabilities missing from the current bot. They also target travel-planning examples with mocked tools; they do not justify adding unrestricted tools to this support application.
