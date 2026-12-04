# Chapter 2 — Principles of Agentic Systems

## Book principles applied

The chapter distinguishes agency, autonomy, and self-governance; surveys reactive, deliberative, and hybrid architectures; and introduces coordination in multi-agent systems. A suitable architecture depends on the task and the level of autonomy that is safe and necessary.

## Project assessment — Partially aligned; autonomy is intentionally limited

The chat path is a mostly deterministic hybrid workflow: intake and session resolution, explicit human-request detection, provider check, retrieval, answer drafting/generation, handoff decision, persistence, and trace. It reacts to user input and uses retrieval/model output as part of a bounded decision path. The live-agent queue provides a human escalation route.

The model itself does not govern goals, plan autonomously, or call tools. There is no multi-agent collaboration. This is a reasonable boundary for a welfare support assistant: a broad autonomous agent is not a requirement, and the system should not independently make consequential service decisions. The project is better described as a **RAG support workflow with agent-oriented observability and handoff** than as a fully autonomous agent.

## Where agentic AI can help

Use narrowly scoped agency to clarify a question, retrieve approved sources, explain a process, or propose an escalation destination. Let deterministic policy and a human operator control sensitive transitions. Potentially use a bounded coordinator only if future workflows demonstrably need multiple validated steps.

## Prioritized tasks

- **P0 — Define the autonomy boundary.** Write down allowed, disallowed, and human-approved actions; explicitly prohibit eligibility determinations, case updates, and irreversible actions by the model.
- **P1 — Document the state machine** for bot, waiting-agent, with-agent, and closed states, including failure, retry, duplicate request, and user-cancel behavior; test each transition.
- **P1 — Make fallback and escalation policy measurable.** Set thresholds from labeled data, and track false answers, false handoffs, and missed handoffs instead of treating a lexical score as validated confidence.
- **P2 — Add bounded clarification** only for ambiguous questions, with a small turn limit and an obvious route to a person.
- **P3 — Reconsider more autonomy only after the above evidence exists.** Keep the current deterministic pipeline if it meets the support need.

## Evidence

- [src/app/api/chat/route.ts](../../src/app/api/chat/route.ts) — staged chat pipeline, retrieval/generation, handoff and persistence.
- [src/lib/agent-trace.ts](../../src/lib/agent-trace.ts) — named pipeline stages and trace model.
- [src/lib/types.ts](../../src/lib/types.ts) — session statuses and agent/handoff types.
- [src/app/api/handoff/route.ts](../../src/app/api/handoff/route.ts) — handoff queue operations.

## Companion-repository comparison

The [Chapter 2 notebook](https://github.com/PacktPublishing/Building-Agentic-AI-Systems/blob/43259fcb1c2321869a7e2bfa94c17418e4b10f0b/Chapter02/Chapter_02.ipynb) implements a `TravelAgent` that sets a booking goal, gets flight options, scores and selects one, then simulates a booking confirmation. Its [travel provider](https://github.com/PacktPublishing/Building-Agentic-AI-Systems/blob/43259fcb1c2321869a7e2bfa94c17418e4b10f0b/Chapter02/travel_provider.py) generates random sample flights/hotels rather than connecting to a real booking system. This illustrates goal → observation → decision → action, but is a teaching simulation, not production-grade autonomous action.

BehzistiSupportBot has an explicit multi-stage workflow but intentionally stops short of model-controlled consequential actions. That is a suitable distinction for this domain. The book example does not imply the support bot should autonomously decide eligibility or act on a person's case.
