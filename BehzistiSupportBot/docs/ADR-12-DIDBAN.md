# ADR-12 — Didban historical answers

**Status:** Accepted (interim)  
**Date:** 2026-12-05

## Context
Didban FAQ exports are useful for lexical recall but are unvalidated, may contain PII residue, and must not be treated as authoritative circulars/laws.

## Decision
1. Import with `governance.validity = available_unvalidated` and `status = published`.
2. Retrieval **allows** them (published filter) but **down-ranks** score ×0.55.
3. Answers that top-hit Didban show an explicit Persian warning label and cap confidence ≤0.4 (handoff suggested).
4. Cloud LLM providers may receive Didban excerpts only when the operator has accepted the knowledge-source privacy notice; prefer local/lexical when unsure.
5. Revocation uses lifecycle override → `revoked` (drops from answer retrieve within cache TTL).

## Consequences
- Golden-set expects abstention on weak/off-topic Didban bleed (`rawConfidence < 0.45`).
- Full allow/deny matrix per provider remains an ops setting; this ADR freezes labeling + ranking rules.
