# P1-11 — Provider comparison on golden set

## Run
App must be up (`EVAL_OPEN=true` for unauthenticated CI):

```bash
npm run eval:providers
# or
POST /api/eval/providers
```

Compares **lexical** (always), **ollama**, and **openai-compatible** when reachable.

## Recorded choice
- Report: `data/eval/reports/providers-*.json`
- Current pick: `data/eval/chosen-provider.json`
- Override: `ANSWER_PROVIDER=lexical|ollama|openai`

Chat still uses `data/runtime/ai-provider.json` for generation; eval can optionally sync when `persistChoice=true` (API default; CLI sets `false`).

## Acceptance
Chosen provider for an environment is written under `data/eval/chosen-provider.json` with passRate + model.
