# ADR — Autonomy / safety boundary (P0-10)

**Status:** Accepted  
**Date:** 2026-12-05

## Allow (no human approval)
- Read-only knowledge lookup (published docs only)
- Lexical/hybrid answer drafts with citations
- Suggest live-agent handoff
- Claim verification / abstention messaging

## Deny (never autonomous)
- Decide eligibility / entitlements for services or benefits
- Mutate cases, payments, HR/identity records, or databases
- Shell, arbitrary HTTP, or internet search from the model
- Auto-publish knowledge or official letters
- Bypass SSO for operator queue/claim/assign

## Human approval required
- Publish / approve knowledge lifecycle transitions (supervisor+)
- Assign conversations across operators
- Any future write-capable tool (must be added to tool register with `requiresApproval: true`)
