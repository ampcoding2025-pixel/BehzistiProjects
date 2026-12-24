# P2 — Bounded orchestrator & tool gateway

## Orchestrator states
`intake → handoff_intent? → retrieve → draft → verify → answer|abstain|handoff → done`

Implementation: `src/lib/orchestrator.ts` (also mirrored in chat: retrieve via gateway + claim verify).

## Tool register
`GET /api/tools` — contracts from `src/lib/tools/registry.ts`

| Tool | Risk | Approval |
|---|---|---|
| `knowledge_lookup` | read | no |

## Gateway
`executeTool` validates schema, role, rate limit, timeout, audits to `audit.jsonl`.  
No DB/shell/internet dispatch paths exist.

## Try
```bash
POST /api/tools
{ "name": "knowledge_lookup", "args": { "query": "مستمری", "appId": "default", "topK": 3 } }
```
