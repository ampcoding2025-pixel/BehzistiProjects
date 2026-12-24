# Agentic AI assessment — BehzistiSupportBot

Assessment date: 2026-12-04  
Book assessed: `building-agentic-ai-systems.epub`, Chapters 1–12  
Companion code reviewed: [PacktPublishing/Building-Agentic-AI-Systems at revision `43259fcb1c2321869a7e2bfa94c17418e4b10f0b`](https://github.com/PacktPublishing/Building-Agentic-AI-Systems/tree/43259fcb1c2321869a7e2bfa94c17418e4b10f0b)  
Scope: EPUB chapter content; the companion repository's README, setup instructions, and available Chapter 2–8 notebooks; BehzistiSupportBot source, documentation, local knowledge-data layout, and chat/RAG/handoff flow. This is a source review, not a production deployment audit or a test of live model outputs.

The local companion files are available in [`../../Building-Agentic-AI-Systems-main/`](../../Building-Agentic-AI-Systems-main/), including the EPUB. The local folder is an extracted download (no `.git` metadata); the README and representative notebook Git blob hashes match the pinned GitHub revision above.

## What the companion code adds to the assessment

The repository provides runnable teaching examples for Chapters 2–8: simulated travel booking and a mock travel provider (Chapter 2); utility scoring and an LLM function/tool example (Chapter 3); reflective agents and feedback examples (Chapter 4); HTN/CrewAI/AutoGen/LangGraph planning and tool patterns (Chapter 5); role-based workers, coordinator, and delegator (Chapter 6); objectives, state, and short-/long-term/episodic-memory examples (Chapter 7); and attention, saliency, and natural-language explanation examples (Chapter 8). These are travel-agent demonstrations—not ready-made controls for a citizen-facing welfare application.

The inspected repository root has chapter directories only for Chapters 2–8. It does not provide chapter example directories for 1 or 9–12. That absence means there is no companion implementation to compare for those chapters; the prose assessment for them still comes from the EPUB. Chapter 12 is promotional in the EPUB.

The notebook examples are useful as design patterns, not evidence that every pattern should be adopted. In particular, simulated booking and preference-feedback examples do not establish safe production authorization, groundedness, personal-data handling, or human approval for BehzistiSupportBot.

## Executive assessment

The project has a solid **bounded support-assistant foundation**: a staged chat pipeline, application-scoped lexical retrieval, selectable LLM providers, guarded instructions, source-oriented responses, confidence-based handoff, a live-agent queue, and trace visibility. That aligns well with the book's emphasis on combining reactive and deliberative elements, clear task scope, useful memory, transparency, and human collaboration.

It is **not yet a fully agentic system** in the book's stronger sense: the model has no callable tools, autonomous planning, delegated AI workers, or learning/reflection loop. This is not automatically a deficiency for a public-benefit support bot. Keeping the model from making entitlement decisions or taking unreviewed external actions is a sensible safety boundary.

| Book chapters | Assessment |
|---|---|
| 1 — Fundamentals of Generative AI | Partially aligned |
| 2 — Principles of Agentic Systems | Partially aligned; deliberately bounded |
| 3 — Essential Components of Intelligent Agents | Partially aligned |
| 4 — Reflection and Introspection in Agents | Partially aligned |
| 5 — Enabling Tool Use and Planning in Agents | Mostly not implemented |
| 6 — Coordinator, Worker, and Delegator | Mostly not implemented; humans do the coordination |
| 7 — Effective Agentic System Design | Partially aligned |
| 8 — Building Trust in Generative AI Systems | Partially aligned |
| 9 — Managing Safety and Ethical Considerations | Important controls remain to be verified or added |
| 10 — Common Use Cases and Applications | Strong fit for conversational support; other use cases are out of scope |
| 11 — Conclusion and Future Outlook | Foundational practices exist; future capabilities are not implemented |
| 12 — Unlock Your Exclusive Benefits | Promotional material; no technical principles to assess |

## Priority key

- **P0 — Before exposing to real users:** privacy, access boundaries, and safe handling of sensitive content.
- **P1 — Before relying on answers for service guidance:** evidence-based quality, grounding, and freshness.
- **P2 — Improve operations and controlled capability:** evaluation, feedback, and safe read-only tools.
- **P3 — Optional/future:** capabilities that are not needed for a reliable support MVP.

Priority is based on the consequences of getting an answer wrong in this welfare-support context, not on how advanced a feature sounds.

## Cross-chapter work queue

1. **P0 — Establish a production privacy and access boundary.** Confirm authentication/authorization at the deployment boundary for chat, handoff, routing, provider/settings, and trace APIs; restrict wildcard CORS to known widget origins. Redact or minimize personal data before it is written to sessions/traces or sent to a cloud provider. Review the Didban excerpt path because the project itself notes that names may remain in historical answers. See Chapters 8–9.
2. **P1 — Create a Persian support-answer evaluation set and release gate.** Include answerable, unanswerable, ambiguous, stale/contradictory, out-of-scope, PII-bearing, and human-handoff cases. Measure retrieval relevance, citation correctness, groundedness, abstention, and handoff outcomes before tuning or changing providers. See Chapters 1, 3, 4, 8, and 10.
3. **P1 — Make knowledge quality and validity explicit.** Require ownership, source, effective date/version, review state, and expiry/review date for circulars and laws; separate verified authoritative material from historical Didban answers. Prevent stale or unapproved sources from being presented as current policy. See Chapters 1, 3, 8, and 9.
4. **P1 — Calibrate answer confidence and verify citations.** The current confidence is derived from lexical match scores and historical-source status, not from measured answer correctness. Tie response claims to actual source IDs and ensure displayed citations are retrieved and relevant. See Chapters 3, 4, and 8.
5. **P2 — Improve retrieval only against the evaluation baseline.** Benchmark the existing lexical matcher first; then compare Persian-capable hybrid/semantic retrieval and reranking. Keep exact/legal terms and app scoping, and retain lexical fallback if it wins for a query type. See Chapters 1, 3, and 7.
6. **P2 — Add a human-reviewed feedback and incident loop.** Allow authorized reviewers to label answers (correct, unsupported, stale, unsafe, wrong handoff), connect labels to test cases, and require review before knowledge or prompts are changed. See Chapters 4, 8, and 9.
7. **P2 — If needed, introduce narrowly scoped read-only tools behind deterministic controls.** Examples: lookup of an approved circular or a public service description. Validate inputs and outputs, log source/version, impose timeouts, and abstain on errors. Never let a model determine eligibility, alter a case, or trigger a consequential action without an explicit human workflow. See Chapters 5–6.
8. **P3 — Do not add a multi-agent framework or multimodal inputs without evidence.** First show that a measured user need cannot be met by the current simple pipeline. If added, start with a single orchestrator and narrowly defined workers, with bounded context, budgets, and human escalation. See Chapters 2, 6, 10, and 11.

## Chapter assessments

- [Chapter 1 — Fundamentals of Generative AI](chapters/chapter-01-fundamentals-of-generative-ai.md)
- [Chapter 2 — Principles of Agentic Systems](chapters/chapter-02-principles-of-agentic-systems.md)
- [Chapter 3 — Essential Components of Intelligent Agents](chapters/chapter-03-essential-components-of-intelligent-agents.md)
- [Chapter 4 — Reflection and Introspection in Agents](chapters/chapter-04-reflection-and-introspection-in-agents.md)
- [Chapter 5 — Enabling Tool Use and Planning in Agents](chapters/chapter-05-tool-use-and-planning.md)
- [Chapter 6 — Coordinator, Worker, and Delegator](chapters/chapter-06-coordinator-worker-delegator.md)
- [Chapter 7 — Effective Agentic System Design Techniques](chapters/chapter-07-effective-agentic-system-design.md)
- [Chapter 8 — Building Trust in Generative AI Systems](chapters/chapter-08-building-trust.md)
- [Chapter 9 — Managing Safety and Ethical Considerations](chapters/chapter-09-safety-and-ethics.md)
- [Chapter 10 — Common Use Cases and Applications](chapters/chapter-10-use-cases-and-applications.md)
- [Chapter 11 — Conclusion and Future Outlook](chapters/chapter-11-future-outlook.md)
- [Chapter 12 — Unlock Your Exclusive Benefits](chapters/chapter-12-exclusive-benefits.md)

## Limits and interpretation

- “Implemented” means evidence found in the repository as inspected; it does not certify that a control is enabled in a particular deployment.
- The project has an explicit local Didban/RAG test plan and warns about historical-data limitations. This assessment treats those as documentation and implementation evidence, not proof of complete privacy review, legal approval, or production readiness.
- The book covers broad agentic patterns. Recommendations here are adapted to a citizen-facing welfare-support assistant; high autonomy, agent swarms, or speculative AGI work would not by themselves improve safety or usefulness.
