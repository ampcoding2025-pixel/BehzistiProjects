# ADR-01 — Product scope (interim)

**Status:** Accepted for pilot  
**Date:** 2026-12-05

## Decision
Ship **one codebase, two surfaces**:
1. **Public/support widget** — end-user Q&A + handoff (`/api/chat`, handoff `request`)
2. **Internal operator console** — knowledge governance, departments, playground (SSO-gated)

They share retrieval/governance but differ in AuthZ: widget chat stays reachable; operator APIs require SSO.

## Consequences
Identity, CORS origins, and acceptance tests must cover both surfaces. Do not merge manager-analytics tools into the public widget context.
