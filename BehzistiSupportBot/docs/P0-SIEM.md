# P0-08 — SIEM-ready audit forward

Audit events are append-only JSONL (`data/runtime/audit.jsonl`) and optionally Postgres.

## Forwarder
```bash
set SIEM_WEBHOOK_URL=https://your-siem/hook
set SIEM_WEBHOOK_TOKEN=optional
npm run siem:forward
```

Cursor: `data/runtime/siem-cursor.json` (byte offset). Loop with `SIEM_FORWARD_INTERVAL_MS=60000`.

Payload shape: `{ source, count, events: AuditEvent[] }`.
