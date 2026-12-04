# Chapter 3 — Essential Components of Intelligent Agents

## Book principles applied

The chapter covers knowledge representation, deductive/inductive/abductive reasoning, learning, utility-based decisions, and planning. For a support assistant, the high-value basics are trustworthy structured knowledge, defensible retrieval and decision thresholds, and careful separation of model-generated text from authoritative facts.

## Project assessment — Partially aligned

Knowledge is represented as typed FAQ, circular, and law records, with source, tags, app scope, and some metadata. Retrieval normalizes Persian/Arabic letter variants and scores lexical overlap. The answer builder returns relevant content, labels historical Didban material, computes a heuristic confidence, and suggests a handoff. The chat route applies the application scope from the session.

This is useful knowledge retrieval and deterministic decision logic, but there is no symbolic/logic-based rule engine, measured utility function, explicit planning algorithm, or adaptive learning loop. The score is a lexical relevance heuristic, not evidence that the final generated answer is correct. Citation behavior and source authority also need to be evaluated; prompts requesting numbered sources do not by themselves prove each model claim is supported.

## Where agentic AI can help

Use better query understanding or semantic retrieval to find relevant approved text, then use an LLM to explain it. Use a rules-based source-validity and escalation layer for current/official claims. Let AI highlight knowledge gaps for human curators rather than automatically changing policy content.

## Prioritized tasks

- **P1 — Define authoritative source metadata and filtering.** Add document owner, authority, effective interval, version, approval state, and supersession link; exclude expired/unapproved content from current-policy answers.
- **P1 — Build retrieval and answer evaluations.** Measure top-k relevance, source correctness, groundedness, completeness, and abstention separately; cover Persian spelling variants and app-scope isolation.
- **P1 — Replace unvalidated confidence semantics.** Name the current value as a match score unless calibrated against labeled outcomes; determine handoff thresholds from observed false-positive/negative costs.
- **P2 — Add verified citation mapping.** Store actual source IDs and relevant excerpts with each answer; verify model-referenced source numbers map to retrieved evidence.
- **P2 — Compare hybrid or semantic retrieval** with lexical baseline; retain explicit app scoping and exact matching for legal identifiers and terminology.
- **P3 — Add learning only through reviewed feedback.** Do not train or auto-publish from raw conversations without redaction, review, and a rollback path.

## Evidence

- [src/lib/types.ts](../../src/lib/types.ts) — `KnowledgeDoc`, source metadata, and application scope.
- [src/lib/knowledge.ts](../../src/lib/knowledge.ts) — knowledge representation and loading.
- [src/lib/rag.ts](../../src/lib/rag.ts) — normalization, lexical scoring, confidence, handoff, and source display.
- [src/lib/ai-provider.ts](../../src/lib/ai-provider.ts) — retrieved context and model instructions.

## Companion-repository comparison

The [Chapter 3 notebook](https://github.com/PacktPublishing/Building-Agentic-AI-Systems/blob/43259fcb1c2321869a7e2bfa94c17418e4b10f0b/Chapter03/Chapter_03.ipynb) demonstrates a travel utility function and an OpenAI tool/function-calling flow for a flight-booking task. This makes the gap in model-invoked tools explicit: BehzistiSupportBot keeps provider calls separate from its deterministic server-side retrieval and handoff functions. The notebook's example is a capability demonstration, not a validation of high-impact decisions or an alternative to approved policy data.
