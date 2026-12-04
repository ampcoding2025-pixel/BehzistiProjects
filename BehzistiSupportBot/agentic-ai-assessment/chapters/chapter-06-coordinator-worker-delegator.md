# Chapter 6 — Exploring the Coordinator, Worker, and Delegator Approach

## Book principles applied

The CWD approach assigns clear roles, delegates work to specialized workers, and coordinates communication, conflict resolution, and knowledge sharing. It is most useful when a task is genuinely separable and the coordination cost is justified.

## Project assessment — Mostly not implemented as AI; human roles exist

There are departments, teams, operator roles, permissions, routing modes, assignment, and a shared queue. The chat pipeline coordinates deterministic stages, while human operators claim or receive conversations. This is operational role-based support, not a multi-agent AI CWD system: no AI coordinator delegates to worker agents, and no agent-to-agent negotiation or result reconciliation is implemented.

The existing human organization is a strong basis for escalation and accountability. Adding several AI agents would add complexity and potentially inconsistent advice without evidence that separate specialized reasoning is needed.

## Where agentic AI can help

If measured demand warrants it, an intent classifier could recommend a department/team or a coordinator could request specialist summaries from narrowly scoped, read-only workers. Human routing remains authoritative; the citizen should receive one coherent, source-backed response.

## Prioritized tasks

- **P0 — Verify role enforcement at the API boundary.** Confirm only authorized operators can view queues, assign/claim/reply/close conversations, and manage routing; UI roles alone are not an enforcement mechanism.
- **P1 — Document human responsibility and escalation ownership** for each intent and for unassigned, after-hours, and disputed conversations.
- **P2 — Measure routing accuracy** against a staff-labeled set before adding an AI routing recommendation; provide a safe manual correction path.
- **P3 — Consider a coordinator/worker design only if needed.** Define each worker's scope, input/output schema, source access, timeout, error recovery, and a coordinator rule for conflicts before implementation.
- **P3 — Keep worker outputs internal until reconciled.** Show the user a single validated answer, not conflicting model personas or internal chain-of-thought.

## Evidence

- [src/lib/types.ts](../../src/lib/types.ts) — human roles, permissions, teams, and session states.
- [src/lib/routing.ts](../../src/lib/routing.ts) — department/team/operator routing and distribution policy.
- [src/app/api/routing/route.ts](../../src/app/api/routing/route.ts) and [src/app/api/handoff/route.ts](../../src/app/api/handoff/route.ts) — routing and handoff APIs.
- [src/app/api/chat/route.ts](../../src/app/api/chat/route.ts) — single model-provider flow.

## Companion-repository comparison

The [Chapter 6 notebook](https://github.com/PacktPublishing/Building-Agentic-AI-Systems/blob/43259fcb1c2321869a7e2bfa94c17418e4b10f0b/Chapter06/Chapter_06.ipynb) defines specialized travel workers (flight, hotel, activity, and transportation), worker tasks, a coordinator that forms a plan, and a delegator that assembles the itinerary. BehzistiSupportBot's departments and operator routing are human operations, not this AI CWD pattern. Its existing human queue is the more appropriate safety control for unresolved or consequential citizen questions.
