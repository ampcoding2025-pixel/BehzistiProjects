# Chapter 9 — Managing Safety and Ethical Considerations

## Book principles applied

The chapter considers adversarial inputs, bias, misinformation, privacy, intellectual property, human-centered design, accountability, data protection, and stakeholder involvement. It calls for proactive testing, monitoring, and governance, particularly where agents can act on flawed information.

## Project assessment — Some safeguards are present; production controls need verification

The project keeps the model's Copilot tool list empty, uses read-only knowledge sync through the AiTicket API, hashes imported case IDs, removes national-code/phone/email patterns in imported excerpts, flags historical answers as unvalidated, and includes a human handoff. Those are positive design decisions.

The repository's own documentation states personal names can remain in Didban answers. User messages are persisted in sessions, and trace records persist question text. Chat/handoff/routing responses set wildcard CORS. The inspected routes do not show authentication/authorization middleware; this source review cannot establish whether a trusted gateway adds those controls in deployment. Before exposing this service outside a controlled environment, verify and enforce access at the relevant API boundary. Retrieved documents and user content also need adversarial-content testing; a prompt instruction alone is not a security boundary.

## Where agentic AI can help

AI can help staff identify likely PII in staged data and triage reviewed quality reports. It should not automatically decide eligibility, alter a beneficiary record, or publish policy. Safety-critical rules and human approvals belong outside model discretion.

## Prioritized tasks

- **P0 — Complete a privacy/data-flow review.** Inventory user messages, trace fields, imported excerpts, provider calls, logs, backups, and retention; redact or minimize personal data before persistence and any cloud transfer.
- **P0 — Confirm and enforce API access control.** Protect chat-adjacent operator and administration endpoints with appropriate authentication and role checks; restrict wildcard CORS to expected origins. Verify any gateway controls with deployment evidence.
- **P0 — Add PII review beyond regular-expression checks.** Include names and contextual identifiers; test multilingual and obfuscated examples, and establish an approved data-handling path for uncertain cases.
- **P1 — Threat-model retrieved content and model instructions.** Treat user messages and imported text as untrusted; test prompt injection, poisoned documents, data exfiltration attempts, cross-app leakage, and unauthorized source access.
- **P1 — Establish a human decision boundary.** Prohibit automated benefit/eligibility decisions and require an accountable reviewer for any future consequential action.
- **P2 — Create incident and governance procedures** for wrong advice, exposed data, stale rules, model/provider changes, and removal or correction of knowledge.
- **P2 — Include service, privacy, accessibility, and frontline stakeholders** in review and evaluation, not only developers.

## Evidence

- [src/lib/didban-sources.ts](../../src/lib/didban-sources.ts) — read-only upstream fetch, imported excerpt filtering, hashed IDs, and limited redaction.
- [src/lib/store.ts](../../src/lib/store.ts) and [src/lib/agent-trace.ts](../../src/lib/agent-trace.ts) — persisted sessions and trace data.
- [src/app/api/chat/route.ts](../../src/app/api/chat/route.ts), [src/app/api/handoff/route.ts](../../src/app/api/handoff/route.ts), and [src/app/api/routing/route.ts](../../src/app/api/routing/route.ts) — wildcard CORS and relevant API surface.
- [docs/DIDBAN-RAG-TEST-PLAN.md](../../docs/DIDBAN-RAG-TEST-PLAN.md) and [README.md](../../README.md) — documented privacy limitations and provider considerations.

## Companion-repository comparison

The companion repository has no Chapter 9 implementation directory or safety notebook at the reviewed revision. Consequently, it adds no implementation evidence for adversarial robustness, privacy governance, or human accountability. Those recommendations here come from the EPUB's safety chapter and the observed BehzistiSupportBot data flows and endpoints; absence of a code example should not be read as reduced importance.
