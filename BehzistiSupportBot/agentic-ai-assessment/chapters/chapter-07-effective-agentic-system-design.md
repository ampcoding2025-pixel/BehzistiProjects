# Chapter 7 — Effective Agentic System Design Techniques

## Book principles applied

The chapter emphasizes focused instructions, explicit objectives and task specifications, contextual awareness, environment/state modeling, monitoring, short- and long-term/episodic memory, context management, and deliberate sequential or parallel workflows.

## Project assessment — Partially aligned

The system has provider-specific instructions, a clear domain and language, retrieved knowledge as context, session history, app-specific knowledge scoping, a staged sequential flow, and pipeline traces. The project docs also explain the knowledge and integration boundaries.

The memory and runtime persistence are local JSON files, with no evident production database/retention strategy in this project. The model prompt receives the current question and retrieved documents, not a deliberately selected conversation history. The data model tracks source validity only for historical Didban items; normal circular/law records lack effective/expiry lifecycle metadata. There is no evidence of limits against unbounded session growth or concurrency-safe shared persistence.

## Where agentic AI can help

Use compact, relevance-filtered context to improve answer continuity and let reviewers identify missing or conflicting knowledge. A support agent can recommend the right clarifying question, but should not infer personal circumstances from unrelated past sessions.

## Prioritized tasks

- **P0 — Specify retention and access for sessions and traces.** Minimize personal data, define deletion/retention behavior, and ensure the runtime storage is not treated as production-grade multi-user persistence without the necessary operational guarantees.
- **P1 — Formalize the conversation/task state model** including app scope, handoff state, failure state, retry behavior, and what context may be reused.
- **P1 — Add lifecycle and provenance metadata to all governed knowledge** and implement current/approved filtering.
- **P2 — Bound context and history.** Select only relevant prior turns, enforce token/size limits, and exclude data from other users or app scopes.
- **P2 — Benchmark workflow efficiency.** Record stage latency and failure rate; keep sequential execution unless independent steps can safely run in parallel.
- **P3 — Use separate short-term and long-term storage** only when operational needs justify it, with appropriate access, backup, deletion, and concurrency controls.

## Evidence

- [src/lib/ai-provider.ts](../../src/lib/ai-provider.ts), [src/lib/ollama.ts](../../src/lib/ollama.ts), and [src/lib/openai-compatible.ts](../../src/lib/openai-compatible.ts) — focused system instructions and retrieved context.
- [src/lib/knowledge.ts](../../src/lib/knowledge.ts) — knowledge cache and knowledge source loading.
- [src/lib/store.ts](../../src/lib/store.ts) — sessions and conversation persistence.
- [src/lib/agent-trace.ts](../../src/lib/agent-trace.ts) — workflow stages and timings.

## Companion-repository comparison

The Chapter 7 notebooks are split into [objective and task design](https://github.com/PacktPublishing/Building-Agentic-AI-Systems/blob/43259fcb1c2321869a7e2bfa94c17418e4b10f0b/Chapter07/Chapter_07_a.ipynb) and [state, environment, and memory](https://github.com/PacktPublishing/Building-Agentic-AI-Systems/blob/43259fcb1c2321869a7e2bfa94c17418e4b10f0b/Chapter07/Chapter_07_b.ipynb). The latter illustrates a LangGraph state with checkpointer for short-term conversation, travel lookup tools for long-term context, and an episodic-memory representation. The current bot's explicit staged flow and persistent sessions cover parts of this design, but do not implement these differentiated memory patterns; in particular, its sessions and traces should not be assumed to provide governed or durable production memory.
