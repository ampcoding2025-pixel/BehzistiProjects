# Chapter 1 — Fundamentals of Generative AI

## Book principles applied

The chapter introduces generative models and LLM-powered agents, and emphasizes that data quality, bias, privacy, compute, ethics, and limits on generalization matter alongside capability. For this project, the most relevant lesson is to treat generated prose as uncertain and dependent on the evidence supplied to the model.

## Project assessment — Partially aligned

The application supports Ollama, an OpenAI-compatible provider, and Copilot, with a lexical RAG draft and prompts instructing the model to answer in Persian, stay grounded in supplied organizational knowledge, avoid inventing legal facts, identify historical Didban answers as unvalidated, and defer when uncertain. The code and project docs explicitly distinguish historical answers from current authoritative rules.

The knowledge loader brings together FAQs, circulars, laws, and imported historical answers. Retrieval is lexical and score-based rather than embedding-based. The current score is not a measured probability of correctness, and there is no repository evidence of a maintained answer-quality benchmark, systematic bias review, or deployment-level privacy assurance. Provider choice alone does not ensure the model is appropriate for Persian, welfare guidance, or the data classification.

## Where generative/agentic AI can help

- Improve wording and conversational accessibility of verified material in Persian.
- Find semantically related, approved knowledge where exact lexical overlap is weak.
- Identify unanswered question themes for staff to use when curating FAQs.
- Help staff draft summaries, with an explicit human review before publication.

Do not use model generation to establish current eligibility, benefit amounts, or legal validity; obtain such facts from approved sources.

## Prioritized tasks

- **P1 — Build a Persian golden set** with representative dialect/spelling variation, legal questions, no-answer cases, and safety-sensitive examples; record expected sources and escalation decisions.
- **P1 — Compare providers on that set** for factuality, Persian quality, citation fidelity, abstention, latency, and data-processing location; record the approved provider/model for each environment.
- **P1 — Add a source governance schema** for owner, authority, effective date, version, approval state, and review/expiry date; keep historical responses visibly distinct.
- **P2 — Benchmark lexical retrieval** before adding embeddings; then compare a Persian-capable semantic or hybrid approach using the same golden set.
- **P2 — Review bias and accessibility** with relevant staff and representative users; include plain-language explanations and a non-AI help path.

## Evidence

- [src/lib/rag.ts](../../src/lib/rag.ts) — lexical retrieval, answer scoring, historical-data labeling.
- [src/lib/knowledge.ts](../../src/lib/knowledge.ts) — FAQ, circular, law, and database knowledge sources.
- [src/lib/ollama.ts](../../src/lib/ollama.ts), [src/lib/openai-compatible.ts](../../src/lib/openai-compatible.ts), [src/lib/ai-provider.ts](../../src/lib/ai-provider.ts) — provider prompts and generation.
- [docs/DIDBAN-RAG-TEST-PLAN.md](../../docs/DIDBAN-RAG-TEST-PLAN.md) — documented dataset caveats and test approach.

## Companion-repository comparison

The companion repository has no Chapter 1 example directory. Its README presents GenAI foundations at a high level; no chapter-specific implementation can be compared. The app-specific assessment above is based on the EPUB and BehzistiSupportBot evidence.

- [Book companion repository at reviewed revision](https://github.com/PacktPublishing/Building-Agentic-AI-Systems/tree/43259fcb1c2321869a7e2bfa94c17418e4b10f0b)
