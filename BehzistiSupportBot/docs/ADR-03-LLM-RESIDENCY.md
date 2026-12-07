# ADR-03 — LLM provider / data residency (interim)

**Status:** Accepted for pilot  
**Date:** 2026-12-05

## Decision
1. **Default answer path:** lexical / hybrid RAG (no cloud).
2. **Preferred generative path:** local **Ollama** on org network.
3. **OpenAI-compatible on internal hosts** (e.g. `10.x` / localhost) may be selected by authorized operators.
4. **Cloud / Copilot:** blocked unless `ALLOW_CLOUD_LLM=true` (runtime hard gate in `assertProviderAllowed`).
5. Golden-set bake-off records the chosen provider in `data/eval/chosen-provider.json` (currently lexical).

## Consequences
Production keeps `ALLOW_CLOUD_LLM=false` until a named business owner signs off any path that may send PII off-box.
