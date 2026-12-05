# P2-05 … P2-09

## Statistics (P2-05)
`GET /api/stats` — catalog  
`GET /api/stats?id=sessions.active` — compute via `stats_query` tool

## Calculations (P2-06)
`POST /api/calc` `{ "op":"sum|avg|rate|percent", "values":[...], "denominator"?: n }`  
Returns formula + provenance.

## Feedback (P2-08)
`POST /api/feedback` actions: `create` → `approve`/`reject` → `apply_golden`  
Golden apply copies previous set to `data/eval/backups/` for rollback.

## Retention (P2-09)
`RETENTION_DAYS=365 npm run retention`  
`RETENTION_DRY_RUN=true` to preview.  
`RETENTION_LEGAL_HOLD_IDS=id1,id2` skips deletion.
