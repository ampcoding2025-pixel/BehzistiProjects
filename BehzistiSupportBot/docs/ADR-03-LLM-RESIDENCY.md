# ADR-03 — LLM provider / data residency (interim)

**Status:** Accepted for pilot  
**Date:** 2026-12-05

## Decision
1. **Default answer path:** lexical / hybrid RAG (no cloud).
2. **Preferred generative path:** local **Ollama** on org network.
3. **OpenAI-compatible / Copilot:** allowed only when operators explicitly select them; Didban unvalidated text follows ADR-12 labeling and should avoid cloud when possible.
4. Golden-set bake-off records the chosen provider in `data/eval/chosen-provider.json` (currently lexical).

## Consequences
Production sign-off still needs a named business owner for any cloud provider that may see PII.
