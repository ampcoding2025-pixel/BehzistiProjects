# Chapter 8 — Building Trust in Generative AI Systems

## Book principles applied

The chapter highlights explainability, uncertainty and bias, clear communication, user control and consent, and responsible development. In a support bot, trust requires the user to know what is sourced, what is uncertain, and how to reach a human.

## Project assessment — Partially aligned

The app shows source-oriented answers, labels historical Didban material, suggests a handoff for low confidence, supports explicit human requests, and exposes pipeline traces in a staff-facing “How it works” surface. Prompts ask the model to abstain when evidence is insufficient and mention numbered sources.

However, a displayed lexical match score is not calibrated answer confidence. Source references generated in model text are not independently validated by the retrieved `sources` object. The UI should make uncertainty and source dates understandable to citizens, and the project needs evidence for user consent and privacy messaging across every provider. The project documentation itself warns that Didban excerpts may contain names.

## Where agentic AI can help

AI can explain a verified circular in plain Persian, identify which parts of an answer came from which source, ask the user whether they want a person, and draft a staff-facing summary for handoff. It should not imply that a generated explanation is an official decision.

## Prioritized tasks

- **P0 — Show a concise privacy/provider notice** before users submit sensitive information; provide a usable human-support alternative.
- **P1 — Present verifiable citations** as structured source metadata (title, type, effective date/link where permitted), not only model-authored source numbers.
- **P1 — Calibrate uncertainty and wording** using labeled outcomes; distinguish “retrieval match,” “source validity,” and “answer correctness.”
- **P1 — Clearly label historical, expired, disputed, or unverified material** in the citizen-visible answer and route consequential questions to a qualified person.
- **P2 — Test accessibility and user control** for clear Persian language, correction, explicit handoff, and recovery from an incomplete/incorrect answer.
- **P2 — Review potential bias** in knowledge coverage and escalation rates across relevant user groups with qualified stakeholders.

## Evidence

- [src/lib/rag.ts](../../src/lib/rag.ts) — source labels, historical warning, heuristic confidence, and handoff suggestion.
- [src/lib/ai-provider.ts](../../src/lib/ai-provider.ts) and [src/lib/ollama.ts](../../src/lib/ollama.ts) — instructions about evidence and uncertainty.
- [src/app/api/chat/route.ts](../../src/app/api/chat/route.ts) — structured `sources` and confidence persistence.
- [docs/DIDBAN-RAG-TEST-PLAN.md](../../docs/DIDBAN-RAG-TEST-PLAN.md) — known limitations of historical answers and personal names.

## Companion-repository comparison

The [Chapter 8 XAI notebook](https://github.com/PacktPublishing/Building-Agentic-AI-Systems/blob/43259fcb1c2321869a7e2bfa94c17418e4b10f0b/Chapter08/Chapter_08_xai.ipynb) demonstrates attention visualization, saliency maps, and natural-language explanations. The project's pipeline traces explain which application stages ran; they are not model-level explanations and do not establish that an answer is faithful to a source. For this RAG use case, traceability to exact retrieved source passages and verified citations is more decision-useful than presenting attention visualizations as proof of correctness.
