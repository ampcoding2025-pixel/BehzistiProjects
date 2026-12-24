# BehzistiSupportBot — RFP Alignment and High-Level Design Assessment

> **Document status:** Assessment and proposed HLD baseline; not an approved production design  
> **Revision:** 0.2  
> **Assessment basis:** Repository source and documentation available at the time of review  
> **Language:** English. The source RFP and reference HLD are Persian.

## 0. Document control and source authority

This report follows the main section pattern of the Ferdosi reference HLD, while adding an evidence-based assessment of the current application and a traceable delivery backlog. It is not a claim that the current MVP meets the RFP, nor an approval of the proposed target architecture.

| Source | Status and use in this report |
|---|---|
| [Behzisti RFP.pdf](./Behzisti%20RFP.pdf) | Primary source for requested scope and acceptance expectations. Version 5.0; the PDF identifies itself as confidential. Page citations below refer to its printed page numbering. |
| [Requirements.pdf](./Requirements.pdf) | DRAFT scope/requirements companion, dated 2026-07-19 (1405/04/28). Useful for detail, but its assumptions and acceptance gates must be confirmed against the approved RFP and stakeholders. |
| [architecture proposed by ferdosi.pdf](./architecture%20proposed%20by%20ferdosi.pdf) | Reference HLD, version 2.0. Used for the requested section format and as a proposal to assess—not as proof of the deployed architecture or a binding technology decision. |
| [BehzistiSupportBot README](../README.md) and source links in this report | Evidence of the application’s current documented behavior and code paths. Source inspection does not prove deployment configuration, operational controls, or production performance. |
| [Agentic AI assessment](../agentic-ai-assessment/README.md) | Supporting assessment against *Building Agentic AI Systems*. It informs the autonomy, tool-control, evaluation, and human-oversight recommendations here. |

## Contents

1. [Purpose and scope](#1-purpose-and-scope)
2. [Executive assessment](#2-executive-assessment)
3. [RFP goals, users, and scope boundaries](#3-rfp-goals-users-and-scope-boundaries)
4. [Existing system baseline (As-Is)](#4-existing-system-baseline-as-is)
5. [Proposed high-level architecture (To-Be baseline)](#5-proposed-high-level-architecture-to-be-baseline)
   - [Architecture in the current implementation](#51-architecture-in-the-current-implementation-as-is)
   - [Book-informed target architecture](#52-book-informed-target-architecture-to-be)
   - [Ferdosi HLD structure: proposed implementation](#53-ferdosi-hld-structure-proposed-implementation)
   - [Architectural principles](#54-architectural-principles)
   - [Target architecture vs. Ferdosi reference](#55-target-architecture-vs-ferdosi-reference)
6. [Major components and responsibility boundaries](#6-major-components-and-responsibility-boundaries)
7. [Request and data flow](#7-request-and-data-flow)
8. [Identity, access control, and session management](#8-identity-access-control-and-session-management)
9. [Knowledge ingestion, governance, and retrieval](#9-knowledge-ingestion-governance-and-retrieval)
10. [Agentic behavior, RAG, and guardrails](#10-agentic-behavior-rag-and-guardrails)
11. [Integrations and APIs](#11-integrations-and-apis)
12. [Data model, retention, privacy, and audit](#12-data-model-retention-privacy-and-audit)
13. [Security, operations, and deployment](#13-security-operations-and-deployment)
14. [User experience, management outputs, and documents](#14-user-experience-management-outputs-and-documents)
15. [Requirement-to-implementation alignment matrix](#15-requirement-to-implementation-alignment-matrix)
16. [Prioritized implementation task list](#16-prioritized-implementation-task-list)
17. [Pilot, verification, and acceptance plan](#17-pilot-verification-and-acceptance-plan)
18. [Open decisions and assumptions register](#18-open-decisions-and-assumptions-register)
19. [HLD package still required for implementation approval](#19-hld-package-still-required-for-implementation-approval)
20. [Final recommendation](#20-final-recommendation)
21. [Evidence links](#appendix-a-evidence-links)
22. [Primary source page map](#appendix-b-primary-source-page-map)

### Status vocabulary

- **Implemented (code evidence):** A relevant behavior exists in the inspected repository. It does not imply production readiness.
- **Partial:** A related building block exists, but an important RFP control, workflow, or acceptance condition is missing.
- **Not evidenced:** No implementation or operational evidence was found in the inspected repository. Verify with the delivery team before treating this as a definitive deployment fact.
- **Scope decision required:** Conflicting or unresolved source documents prevent a reliable design decision.

## 1. Purpose and scope

The Behzisti RFP describes an organizational management assistant for Persian-language, source-grounded answers and management work—not simply a public FAQ chatbot. It asks for a controlled platform that can use approved organizational documents and services, preserve conversation history, support human review, and produce traceable management outputs.

The current [BehzistiSupportBot README](../README.md) describes a Persian organizational support bot with lexical retrieval over FAQs, circulars, laws, and historical answers, plus a live-agent handoff. Its visible experience includes a floating widget that can be installed in other applications. That is a meaningful product and scope difference:

1. The DRAFT [Requirements.pdf](./Requirements.pdf), especially pp. 3–5 and 15–16, frames Phase 1 around managers and a management assistant. It must not be treated as approval for a public-facing, anonymous service.
2. The RFP calls for organizational users, permission-controlled sources and services, and a defined deployment and security boundary.
3. Before architecture or acceptance is baselined, stakeholders must decide whether this project is being adapted into the internal management assistant, retained as an external support bot, or split into separately governed products.

**Interpretation of “eHDL”:** This report treats that as **HLD (High-Level Design)**, consistent with the named reference PDF.

## 2. Executive assessment

**Current state:** A useful MVP for bounded conversational support: a Next.js/TypeScript application, Persian/RTL UI, lexical retrieval, selectable LLM providers, basic source display, locally persisted sessions/traces, and an operator handoff flow.

**RFP alignment:** Partial at the interaction and prototype level; not demonstrated as an enterprise-ready RFP implementation. The largest gaps are scope alignment, identity and API-enforced authorization, document permissions and lifecycle, durable/auditable storage, source-precise citations, approved tools and statistics, controlled document generation, deployment/continuity controls, and measurable acceptance evidence.

**Agentic-AI position:** The RFP does not justify an unrestricted autonomous agent. The suitable target is a **bounded, auditable assistant workflow**: retrieve only authorized and currently published evidence, call only explicitly approved read-only tools, return source-grounded results, and require human review for official or consequential outputs. Any increase in autonomy should be independently authorized, evaluated, and logged.

### Decision summary

| Area | Assessment |
|---|---|
| Product/scope fit | **Scope decision required** — public-support widget and manager-only draft scope are not interchangeable. |
| Persian chat and handoff | **Partial** — core chat and operator handoff exist; the RFP’s management workflows and service-user controls are not demonstrated. |
| Retrieval and citations | **Partial** — lexical retrieval and basic source labels exist; authorization-before-retrieval, formal validity/version rules, and page/section citations are not demonstrated. |
| Identity and security | **Not evidenced / partial building blocks** — role definitions exist, but SSO/2FA and server-side authorization are not demonstrated. |
| Knowledge operations | **Partial** — static JSON and one read-only historical-answer sync exist; governed upload/OCR, review, approval, publication, versioning, and rapid revocation are not demonstrated. |
| Operations and acceptance | **Not evidenced** — no production SLA, backup/restore, RPO/RTO, SIEM, load, or RFP acceptance-test evidence was found in the inspected material. |

## 3. RFP goals, users, and scope boundaries

### 3.1 Intended outcomes

The RFP expects a system to make organizational information easier to find and use, reduce manual preparation time, support traceable answers and analysis, preserve conversation context, centralize access controls, reduce data leakage and unauthorized tool use, and permit model replacement without redesigning the whole solution. The DRAFT requirements add a manager-oriented workflow for finding evidence, preparing analysis, and drafting management content.

### 3.2 User and service boundaries

The DRAFT requirements describe 45 managers as an initial user population, with per-user service permissions, document-category permissions, and personal accounts; they also describe an initial administrator panel. Its stated concurrency assumptions distinguish seven ordinary concurrent users from a design minimum of ten. These are **draft assumptions**, not confirmed production sizing commitments.

The current application has roles and operator/department/team concepts, but the inspected code does not establish organizational identity, manager-specific spaces, document-category authorization, or API-level enforcement. Do not infer these from UI labels or role data structures.

### 3.3 In-scope capability groups

Based on the primary RFP and its detailed draft companion:

- Persian RTL interaction, conversation continuity, search, notifications, and responsive/web or installable-client expectations.
- Direct text input and ingestion of speech and files, including text PDF, scanned PDF, Word, and editable extracted text; OCR and extraction-status visibility.
- Controlled official-knowledge ingestion, categorization, source metadata, validity/version tracking, review, approval, publication, deactivation, audit history, and source-level retrieval permissions.
- Grounded chat and analysis with evidence references; clear abstention or conflict handling; separation of official data from model interpretation and calculations.
- Approved, read-only organizational statistics/service integrations, with deterministic calculations and authorization, validation, logging, and rate limits at the tool boundary.
- Management summaries, reports, analytics, follow-up and risk/action extraction, and draft document generation with templates, Persian formatting, sources, AI labels, and human approval.
- Identity, role and permission administration; retained conversation history; operational monitoring; security, audit, backup, recovery, training, handover, and support.

### 3.4 Out-of-scope assumptions requiring confirmation

- Public/citizen-facing anonymous access is **not established** by the manager-focused DRAFT scope.
- Internet search, arbitrary code execution, direct database access by an agent, and unregistered tools are prohibited by the DRAFT Phase 1 constraints.
- A production deployment location, LLM model/provider, and final concurrency/SLA sizing are not settled by the available documents. The DRAFT explicitly says the model deployment location is unselected.

## 4. Existing system baseline (As-Is)

The current implementation is best understood as an MVP, not the enterprise architecture described in the reference HLD.

| Concern | Current evidence | Assessment |
|---|---|---|
| Web UI | Next.js/React, Persian RTL, user chat and knowledge/operator surfaces are documented in the [README](../README.md). | Implemented at MVP level; complete RFP client matrix and accessibility/mobile acceptance are not evidenced. |
| Chat pipeline | [Chat API](../src/app/api/chat/route.ts) performs retrieval, provider selection, response persistence, trace construction, and handoff decisions. | Implemented; not yet the full policy-governed RFP request lifecycle. |
| Retrieval | [rag.ts](../src/lib/rag.ts) uses Persian normalization and lexical token scoring over loaded documents. | Implemented prototype retrieval; not semantic/vector retrieval or a relevance/groundedness acceptance guarantee. |
| Knowledge loading | [knowledge.ts](../src/lib/knowledge.ts) reads JSON FAQ/circular/law folders and enabled Didban records. | Partial; static/local content plus one upstream data path, not a document governance platform. |
| Citations | The chat returns source ID, title, type and lexical score; [rag.ts](../src/lib/rag.ts) renders basic source labels. | Partial; RFP-grade document number, version, date, page/section, issuer, validity and provenance are not consistently emitted. |
| LLM providers | The README documents Copilot, Ollama and OpenAI-compatible options. | Provider choice exists; approval, hosting, data residency, sensitive-data policy, and model-specific acceptance remain deployment decisions. |
| Historical data integration | [Didban sync](../src/lib/didban-sources.ts) is documented as read-only via an API, with some redaction and historical answers marked unvalidated. | Partial; it is not evidence of the RFP’s approved statistics/service API catalog. Personal names may remain in historical answer text per README. |
| Session persistence | [store.ts](../src/lib/store.ts) writes sessions to `data/runtime/sessions.json`. | Implemented for a local MVP; no multi-instance database, per-user ownership enforcement, retention job, encryption, or recovery evidence. |
| Agent traces | [agent-trace.ts](../src/lib/agent-trace.ts) stores local traces. Chat code suppresses trace-save failure for the user response. | Useful observability prototype; not an independent, tamper-resistant audit trail or SIEM integration. |
| Roles and routing | [roles.ts](../src/lib/roles.ts), routing and handoff structures define operator roles and permissions. | Partial; authorization must be verified and enforced at every API/resource boundary. Inspected endpoints such as [handoff GET](../src/app/api/handoff/route.ts) return queue/agent data without an evident authenticated principal check. |
| Knowledge API | [knowledge GET API](../src/app/api/knowledge/route.ts) enumerates/scopes visible data by app ID; it does not demonstrate a governed upload/approval API. | Partial. App ID filtering is not a substitute for user authorization or category-level ACL enforcement. |
| File/OCR, document generation, analytics | No complete RFP workflow evidenced in inspected source. | Not evidenced. |

### 4.1 Key code-level caveats

- [store.ts](../src/lib/store.ts) catches errors while opening the JSON store and initializes an empty store. This is acceptable only as a local-development convenience; it is not a durable production persistence strategy.
- [knowledge route](../src/app/api/knowledge/route.ts) sets `Access-Control-Allow-Origin: *`. This is not an authorization control and needs an approved origin/access policy before any protected organizational data is exposed.
- [chat API](../src/app/api/chat/route.ts) may return an LLM-generated response with no retrieved chunks for some providers and then mark confidence zero / suggest handoff. The RFP requires explicit, validated source grounding and uncertainty behavior; an implementation test must verify that an unsupported generated answer is not presented as an authoritative answer.
- Basic role constants and local traces should be retained as useful prototypes, but must not be represented as production RBAC or immutable audit.

## 5. Proposed high-level architecture (To-Be baseline)

The target below is a recommendation derived from the RFP and the reference HLD, not a statement that these services currently exist. Keep the existing application only if the scope decision confirms it is the intended product and the security boundaries can be made suitable.

### 5.1 Architecture in the current implementation (As-Is)

The implemented design is a **single Next.js application and API with a staged, bounded chat pipeline**, not the multi-layer enterprise platform described by the Ferdosi HLD. It already has useful components—UI, chat route, lexical retrieval, selectable LLM adapters, handoff queue, JSON session persistence and local traces—but these are mostly colocated in the application and local runtime storage.

```mermaid
flowchart LR
  USER[User / embedded widget] --> WEB[Next.js and React UI]
  WEB --> CHAT[Chat API route]
  CHAT --> INTENT[Handoff intent check]
  INTENT --> RAG[Lexical RAG]
  RAG --> JSON[FAQ / circular / law JSON]
  RAG --> DIDBAN[Didban read-only API sync]
  RAG --> DRAFT[Lexical grounded draft]
  DRAFT --> PROVIDER[Optional Ollama / OpenAI-compatible / Copilot generation]
  PROVIDER --> DECIDE[Confidence and handoff decision]
  DECIDE --> SESSION[Local sessions.json]
  DECIDE --> TRACE[Local agent-traces.json]
  DECIDE --> ANSWER[Chat response with basic source labels]
  DECIDE --> QUEUE[Operator handoff queue]
```

**What this architecture proves:** an MVP interaction loop, retrieval over configured content, provider adapters and human handoff. **What it does not prove:** organizational authentication, source-category authorization, knowledge publication controls, exact page-level citations, durable multi-instance persistence, an independent audit trail, production operations or RFP acceptance. This diagram is an evidence-based logical view of the repository, not a verified production deployment topology.

### 5.2 Book-informed target architecture (To-Be)

The book-informed design preserves the simplicity of a bounded workflow while adding explicit trust boundaries and policy enforcement. The model is not the system controller: it may propose a grounded answer or a typed request for an approved tool, while deterministic application services decide whether that request is authorized and execute it.

```mermaid
flowchart LR
  USER[Authorized manager / operator] --> UI[Persian RTL client]
  UI --> IDP[Organization SSO / MFA]
  UI --> API[Authenticated application API]
  IDP --> API
  API --> POLICY[Deterministic policy enforcement]
  POLICY --> ORCH[Bounded workflow orchestrator]
  ORCH --> RETR[Authorized retrieval]
  RETR --> LIFE[Published valid knowledge only]
  LIFE --> DOC[(Versioned document storage)]
  LIFE --> INDEX[(Search index / optional vector index)]
  ORCH --> MODEL[Approved LLM endpoint]
  MODEL --> ORCH
  ORCH --> TOOLREQ[Typed tool request]
  TOOLREQ --> GATE[Tool policy gateway]
  GATE --> TOOLS[Approved read-only APIs]
  ORCH --> REVIEW[Human review / handoff]
  API --> DB[(Durable operational store)]
  POLICY --> AUDIT[Independent audit / SIEM]
  GATE --> AUDIT
  ORCH --> AUDIT
```

#### 5.2.1 Architecture principles from the book applied to this project

| Principle | Application here | Explicitly avoid |
|---|---|---|
| Bounded autonomy | A finite workflow: authorize → retrieve → verify evidence → answer/abstain → persist/audit → hand off if needed. | Open-ended autonomous loops or model-controlled workflow state. |
| Tools as controlled capabilities | Typed, allowlisted, read-only tools behind policy code; authorization, validation, timeout, rate limit and audit on every call. | Direct DB access, arbitrary code/shell, unrestricted network or model-invented tool execution. |
| Context and memory are scoped | Keep session ownership, source ACLs, data classification and retention explicit; pass only authorized evidence needed for the task. | Treating all past chats or retrieved content as trusted, global memory. |
| Reflection is verification, not authority | Deterministic citation/source checks and measured quality gates can trigger abstention or human review. | Relying on a second LLM opinion as the sole proof that a claim is true. |
| Human-agent collaboration | Route conflicts, low evidence, sensitive decisions and official drafts to a named reviewer with a clear approval state. | Allowing AI-generated content to become official knowledge or approval automatically. |
| Evaluation-driven complexity | Benchmark lexical retrieval before adding embeddings, rerankers, planner frameworks or multi-agent patterns. | Adding agents/vector stores because they appear more advanced without measured benefit. |
| Observability and reproducibility | Record source/version IDs, policy decisions, model/provider, tool inputs/outputs, timing, outcome and reviewer; protect audit integrity. | Treating bounded local UI traces as a compliant audit repository. |

This design intentionally uses a **single orchestrator and deterministic workflow** as the initial target. Worker agents, long-term memory, or autonomous planning are future options only if a measured requirement justifies them and separate safeguards are approved.

#### 5.2.2 Recommended answer and tool sequence

```mermaid
sequenceDiagram
  actor U as Authorized user
  participant API as Authenticated API
  participant P as Policy engine
  participant R as Authorized retrieval
  participant M as Approved model
  participant G as Tool gateway
  participant A as Audit / SIEM
  participant H as Human reviewer
  U->>API: Ask question with session and scope
  API->>P: Resolve identity, grants, limits
  P-->>API: Allow / deny with policy context
  API->>A: Record access decision
  API->>R: Search only permitted published sources
  R-->>API: Evidence with source version and page/section
  API->>M: Generate from bounded evidence
  M-->>API: Answer or typed read-only tool proposal
  opt Approved tool is necessary
    API->>G: Validate identity, tool, arguments and scope
    G->>A: Record invocation and decision
    G-->>API: Typed result or explicit error
  end
  API->>API: Validate citations, sufficiency and conflict policy
  alt Evidence is insufficient or conflict needs judgment
    API->>H: Create review/handoff item with evidence
    API-->>U: Uncertainty notice and review status
  else Answer is supported
    API-->>U: Answer with source citations and provenance
  end
  API->>A: Record outcome, sources, model and timings
```

### 5.3 Ferdosi HLD structure: proposed implementation

The following table maps the reference HLD’s main sections to concrete implementation work, book-informed safeguards, and the current baseline. This is the recommended structure for the approved implementation HLD and the staged delivery.

| Ferdosi HLD section | What to implement for BehzistiSupportBot | Current baseline and book-informed design |
|---|---|---|
| 1. Purpose and scope | Approve user population, manager/public boundary, use cases, data classes, channels, exclusions and phases. | Current support bot differs from manager-oriented draft. Book principle: define the agent’s task and authority before increasing autonomy. |
| 2. Overall architecture | Keep the current app as an MVP client if approved; add authenticated API, policy layer, bounded orchestrator, governed knowledge/retrieval, tool gateway, durable stores, human review and independent audit. | Current app is colocated Next.js/API + local JSON/lexical RAG; recommended target diagram above. |
| 3. Main system components | Specify service responsibility, trust boundary, owner, API contract, failure mode and data classification for each component. | UI, RAG, provider and handoff exist partially; identity, lifecycle, tool gateway and enterprise audit are gaps. |
| 4. Request-processing flow | Implement authorize-before-retrieval, evidence sufficiency/conflict checks, answer/abstain, citation validation, audit and handoff. | Existing staged chat pipeline is a useful starting point, but confidence based on lexical scores is not fact verification. |
| 5. Identity and session management | Integrate SSO/2FA, server-validated claims, per-user history access, session expiry/revocation and route-level RBAC. | Role definitions exist; identity and complete endpoint authorization are not evidenced. |
| 6. Request and handoff management | Persist request lifecycle, assignment, service scope, human review, escalation, resolution and audit in durable storage. | Local handoff queue exists; enterprise authorization, workflow SLAs and durable storage are not evidenced. |
| 7. Knowledge ingestion/versioning | Support permitted files/OCR, editable extraction, metadata validation, review/approval/publication, immutable versions, deactivation and rapid index/cache invalidation. | JSON corpus and Didban sync are present; formal lifecycle is not. |
| 8. Two-stage RAG and guardrails | Stage 1: authorized retrieval and deterministic evidence/policy checks. Stage 2: constrained generation followed by code-level citation/claim checks; otherwise abstain/human review. | Existing lexical retrieval and optional generation lack demonstrated RFP-grade authorization and output validation. Avoid claiming an LLM judge alone is a guardrail. |
| 9. System integrations | Create an approved service catalog and gateway with typed schemas, read-only scopes, input/output validation, timeout, rate limit, idempotency where relevant and audit. | Didban read-only API is a starting pattern, not a full integration platform. |
| 10. Security and NFRs | Deliver threat model, access controls, privacy, encryption/key management, audit/SIEM, 99.5% availability, response times, backups, RPO/RTO and deactivation tests. | Targets are specified in RFP, but no production-control evidence was found. |
| 11. Technology stack | Decide from hosting, security, integration, operations and measured retrieval requirements; define supported model interfaces and test parity. | Existing TypeScript/Next.js can remain; do not mandate FastAPI/PostgreSQL/vector DB without approval. |
| 12. Deployment and environments | Approve on-prem/private cloud; isolate dev/test/prod; manage secrets, egress, deployment/rollback, backup/restore and model changes. | Deployment topology and operating controls are not evidenced in the repository. |
| 13. Summary and rollout | Gate with security review, controlled pilot, acceptance evidence, training, handover, warranty/support and data export. | No completed RFP pilot or acceptance report was inspected. |

### 5.4 Architectural principles

1. **Authorize before retrieval and tool execution.** Apply user identity, service, workspace, and document-category permissions on the server before any protected content is placed in model context.
2. **Keep the model outside the trust boundary.** The model proposes text or a request for an approved tool; deterministic policy code validates identity, arguments, scope, limits, and output before execution.
3. **Use bounded workflows, not an unrestricted autonomous loop.** In Phase 1, use explicit workflow steps for retrieve, cite, answer/abstain, and handoff. Any automatic tool call must be read-only and allowlisted.
4. **Treat knowledge lifecycle state as a runtime security property.** Only current, published, authorized versions can ground new answers; deactivation must invalidate relevant caches, indexes, and active retrieval within the RFP’s five-minute target.
5. **Keep authoritative evidence distinct from model-generated analysis.** Statistics and calculations come from authorized services and deterministic code; interpretation is labelled separately.
6. **Keep audit independent from application conversation storage.** Record relevant identities, policy decisions, source versions, model/provider, tool calls, results, errors and approvals without relying on mutable chat traces alone.
7. **Make model/provider replacement explicit and testable.** Provider abstraction is useful only when each approved deployment has data-handling rules, configuration, evaluation and rollback.

### 5.5 Target architecture vs. Ferdosi reference

The Ferdosi HLD v2.0 proposes a layered React RTL / FastAPI / AI service / PostgreSQL, Redis, object and vector storage design, an OTP/REST integration gateway, and a two-stage RAG/guardrail flow (reference HLD pp. 1–9). The architecture direction is compatible with several RFP needs, but it is still a proposal. This assessment does not select FastAPI, PostgreSQL, Redis, a specific vector store, or a particular model. Final choices require technology-office/security approval, deployment constraints, integration contracts, and operational sizing.

The reference HLD’s generic “public users” widget language must be reconciled with the internal-manager scope in the Requirements DRAFT. The same deployment should not mix anonymous public access and protected managerial knowledge unless separate identity, data, retrieval, and operational boundaries are explicitly designed and approved.

## 6. Major components and responsibility boundaries

| Component | Responsibility in target design | Current state |
|---|---|---|
| Web client / manager console | Authorized chat, source inspection, history, review and management workflows; Persian RTL and Jalali display where required. | Chat and some knowledge/operator UI exist; complete management-assistant workflows and client matrix are not evidenced. |
| Identity and session service | SSO/2FA, token/session lifecycle, role/service grants, user ownership and re-authentication. | Not evidenced. |
| Policy/authorization layer | Enforce service, workspace, source category and tool permissions server-side on every request. | Role definitions exist; enforcement is not demonstrated across API routes. |
| Assistant orchestrator | Run bounded, observable steps; enforce prompt/context policy, abstention, approval and handoff. | Chat flow has stages/traces; no complete central policy/approval workflow demonstrated. |
| Knowledge ingestion and lifecycle | Upload, extract/OCR, validate metadata, review, version, approve, publish, revoke and re-index. | JSON folders and Didban sync exist; full lifecycle absent/not evidenced. |
| Retrieval service | Permission-filtered search, metadata-aware ranking, citations and source validity. | Lexical retrieval with simple score. |
| Tool gateway | Catalog and execute explicitly approved read-only APIs; validate inputs/outputs, rate-limit and log. | Didban API sync exists; general approved tool gateway/catalog is not evidenced. |
| Document and analytics service | Deterministic calculations, template-based draft outputs, source lists, review and export. | Not evidenced as an RFP-complete capability. |
| Operational data service | Durable sessions, requests, configuration and workflow states. | Local JSON stores. |
| Audit/observability | Independent audit, health/latency/quality metrics, alerting and SIEM forwarding. | Local traces and application logs; compliance-grade audit/monitoring not evidenced. |

## 7. Request and data flow

### 7.1 Grounded answer flow

1. Authenticate the user; resolve role, permitted services, workspaces, document categories and session ownership.
2. Validate request size, content type, rate limits and data classification.
3. Resolve the requested corpus/service scope and apply authorization **before retrieval**.
4. Retrieve only published, valid, non-revoked evidence. Preserve document ID, version, issuer, date, section/page and permission context.
5. Determine whether evidence is sufficient, current and non-conflicting. If not, answer with a clear abstention/uncertainty notice or queue human review.
6. Generate a response constrained to retrieved evidence. Keep direct official facts distinct from any model interpretation.
7. Validate citations and claims. Do not treat lexical match score as proof of factual grounding.
8. Present the answer with source metadata and an auditable handoff option.
9. Persist the conversation and independent audit event under the user’s retention/visibility policy.

### 7.2 Approved statistics/tool flow

1. Select only a service from the administrator-approved catalog and confirm the current user is authorized for it.
2. Validate tool name, arguments, date range, units and response schema; reject unsupported or ambiguous requests.
3. Call the allowlisted read-only endpoint through the gateway with timeout, rate limit and correlation ID.
4. Calculate totals, percentages, comparisons and charts in deterministic code; record formula, input values, time range and units.
5. Present the official response and model commentary separately, with service name, effective time and assumptions.
6. Log authorization, request/result metadata and errors; redact sensitive values according to the approved audit policy.

The model must not connect directly to internal databases, execute arbitrary code, or reach arbitrary Internet endpoints in Phase 1.

## 8. Identity, access control, and session management

### 8.1 Required target controls

- Individual organizational accounts; SSO and 2FA/OTP as approved by the identity owner.
- Server-validated identity and role on every protected API request; no trust in client-supplied `agentId`, `appId`, role, department or team identifiers.
- Separate permissions for services, source categories, workspaces and any sensitive action; enforce the same policy for chat retrieval, history, exports, admin operations and integrations.
- Session issuance, expiry/revocation, concurrent-session policy, logout, CSRF/CORS policy, request throttling, and secure secret/key handling.
- Conversation history search/retrieval for 12 months as specified by the RFP, with strict per-user access and auditable administrative access.
- Human approval for official use, publication, or distribution of AI-generated documents and extracted organizational facts.

### 8.2 Current assessment

Role names and capability flags exist in [roles.ts](../src/lib/roles.ts), but the inspected chat, knowledge and handoff routes do not show an authenticated principal and complete server-side authorization path. These definitions are useful starting data, not evidence that the RFP’s identity model is implemented. Until route-level authorization is proven, do not expose the application to untrusted networks or real protected data.

## 9. Knowledge ingestion, governance, and retrieval

### 9.1 Target lifecycle

`Received → extracted/OCR → metadata-validated → reviewed → approved → published/indexed → revised or deactivated → retained for audit`

Each formal source should carry, at minimum, title, type/category, document number, issuer, effective/issue date, version, validity interval/status, source file and page/section mapping, uploader, reviewer/approver, publication state and change history. The RFP requires previous versions and state changes to remain auditable; unpublished, inactive or unauthorized sources must never ground official answers. Deactivation should affect new answers, usable retrieval results and relevant active caches within five minutes (RFP pp. 8–10; draft requirements pp. 7–8).

### 9.2 Ingestion target

- Support text, text PDF, scanned PDF, Word and speech/audio inputs within the agreed Phase 1 scope.
- OCR/extraction must preserve Persian text as well as page/section and extraction provenance; show processing errors and allow human correction of extracted text.
- Metadata validation and duplicate detection should precede indexing/publication.
- Use a review/approval gate for authoritative documents and any system-extracted fact proposed as official organizational knowledge.
- Re-index or invalidate caches on publication, revocation and version changes; verify the five-minute deactivation objective with a timed test.

### 9.3 Retrieval and answer target

- Enforce category/user permissions and publication/validity filtering before content, title, summary or snippet reaches the model.
- Use retrieval/ranking appropriate to Persian queries; compare lexical, embedding and hybrid approaches using a labeled evaluation set rather than selecting a vector database by assumption.
- Return document title, type, number, issuer, version, date, effective status, page/section and stable source ID for each factual claim where available.
- Detect missing, stale and conflicting evidence; show the conflict and request human review when approved precedence rules do not resolve it.
- Keep historical case answers visibly unvalidated and do not present them as formal policy.
- Do not automatically promote chat answers or user feedback into approved organizational knowledge.

## 10. Agentic behavior, RAG, and guardrails

### 10.1 Appropriate Phase 1 autonomy

The current application already has a staged chat pipeline, retrieval, provider adapters and human handoff. That is a sensible foundation for a *bounded* assistant, but the RFP’s critical controls require more than an agent trace or prompt instructions.

| Capability | Recommended control |
|---|---|
| Document search | Read-only and authorization-filtered; only published and valid versions. |
| Statistics/service calls | Allowlisted catalog; server-side permission check; typed schemas; deterministic result calculations; rate limits and complete audit. |
| Drafting | Draft only, label as AI-generated, cite evidence and require named human review/approval before official use or distribution. |
| Uncertainty/conflict | Abstain or mark “human review required”; never fabricate a number, source, date, identity or official status. |
| External access | Disabled in Phase 1 unless a separately approved, constrained capability is designed. No arbitrary Internet, database, shell or code-execution tools. |
| Feedback | Collect and evaluate as feedback; no automatic prompt, model or knowledge change. |
| Model/provider selection | Allow only approved providers/configurations; prevent provider selection from bypassing privacy, logging or evaluation policy. |

### 10.2 Book-informed engineering application

The [chapter assessments](../agentic-ai-assessment/README.md) identify relevant book principles: bounded agents, controlled tools, explicit state and handoff, evaluation, traceability, and human oversight. For this project, apply those principles as follows:

1. Prefer a deterministic workflow with narrow agent responsibilities over a free-form planner for first release.
2. Treat retrieved documents and tool output as untrusted input; keep instruction and evidence boundaries explicit.
3. Validate tool requests and outputs in application code, not solely through model instructions.
4. Record the evidence, policy decision, provider/model, tool calls, abstention/handoff and approval result needed to reconstruct an answer.
5. Evaluate retrieval, citations, refusal, permissions, Persian output and latency as a versioned test suite before enabling a model or workflow.
6. Introduce additional autonomy only behind a feature flag and an approval gate backed by documented risk analysis and test evidence.

## 11. Integrations and APIs

The primary RFP anticipates portal/correspondence, customer or service interaction systems, approved statistics/services (for example OpenAPI-described services), and data-entry interfaces for other systems (RFP p. 8). Each proposed integration needs a named owner, purpose, source of authority, authentication method, data contract, permitted operations, availability assumptions, retry/idempotency behavior, rate limits, error handling, logging/redaction rules and acceptance tests.

The current Didban connection is documented as a read-only AiTicket API integration in the [README](../README.md) and implemented in [didban-sources.ts](../src/lib/didban-sources.ts). This is a useful pattern for avoiding direct SQL access, but it does not establish the RFP integrations or the approved official-statistics service. Do not expose the upstream API to the LLM directly; put a validated tool/API gateway between the assistant and each service.

## 12. Data model, retention, privacy, and audit

### 12.1 Minimum logical records for the target HLD

- **Identity/grant:** organizational user ID, role, service/workspace/category grants, grant source and lifecycle.
- **Knowledge source/version:** immutable source and version IDs, metadata, classification, validity, lifecycle state, file/extraction provenance, permissions and approvals.
- **Evidence chunk:** source/version ID, page/section, text location, index state and access-policy reference.
- **Conversation/session:** owner, scope, timestamps, state, messages, citations, model/provider and retention/visibility policy.
- **Tool invocation:** catalog entry, caller, authorization decision, validated arguments, correlation ID, response metadata, timing and result status.
- **Draft/approval:** template/version, inputs/evidence, generated artifact, AI label, reviewer, approval/rejection and distribution status.
- **Audit event:** actor, action, resource, decision, time, correlation ID and integrity/forwarding status.

These are logical requirements, not a final schema or technology selection.

### 12.2 Retention and protection targets

- Conversation history: 12 months, searchable and retrievable only by the permitted user/administrator under policy (RFP p. 12).
- Audit: independent, tamper-resistant retention for at least 24 months and forwarding to the organization’s SIEM (RFP pp. 15–16; confirm against the final controlled copy).
- Backups: daily; RPO no greater than 24 hours; RTO no greater than 4 hours.
- Ownership and portability: organizational ownership of data, documents, history and project-specific outputs; documented usable export and transition support (RFP pp. 17–18).
- Development/test: no real organizational personal or confidential data unless expressly approved and protected under the organization’s data policy.
- Model training: organizational data must not be used to train a provider model absent explicit approval and contract controls.
- Encryption in transit and at rest; centrally managed keys and secrets; defined data classification, minimization, redaction and deletion.

Current local JSON persistence is not sufficient evidence for these obligations. The approved target must select production persistence and backup/audit controls based on hosting and security review.

## 13. Security, operations, and deployment

### 13.1 Security boundary

Target deployment is on-premises or an explicitly approved private-cloud environment, consistent with the primary RFP and the DRAFT’s unresolved deployment decision. Required design inputs include network zones, identity integration, outbound model/API routes, secrets and key ownership, data residency, endpoint protection, patching, vulnerability management, incident response, audit/SIEM, and dev/test/prod isolation.

The LLM must not have direct database or internal network access. Only the application/service layer can call approved systems, and only through individually authorized and logged interfaces. Hosting a model locally does not by itself satisfy identity, authorization, privacy, audit, resilience or output-quality requirements.

### 13.2 Availability and measurable operational targets

The primary RFP specifies the following measurable targets (confirm calculation windows and test definitions with the purchaser):

| Measure | Target in source material |
|---|---:|
| Monthly service availability | 99.5% |
| Meaningful first response | ≤10 seconds |
| Final response | ≤30 seconds |
| Knowledge deactivation propagation | ≤5 minutes |
| Backup frequency | Daily |
| Recovery point objective (RPO) | ≤24 hours |
| Recovery time objective (RTO) | ≤4 hours |

The draft’s initial concurrency estimates (7 ordinary simultaneous users, design minimum 10) and 45-manager population must be validated before load-test sizing. No repository evidence demonstrates these targets.

### 13.3 Operational evidence required

- Health/readiness endpoints and dependency/provider health monitoring.
- Structured logs, correlation IDs, privacy-safe metrics, alert thresholds and incident playbooks.
- Capacity and load tests against agreed user/request/data volumes.
- Backup restore and disaster-recovery exercise evidence.
- Deployment, migration, rollback, secrets rotation and model/provider change procedures.
- Warranty/support scope, escalation, response/resolution targets and operator training.

## 14. User experience, management outputs, and documents

The current Persian/RTL interface and live-agent handoff are useful foundations. The RFP additionally asks for Jalali date handling, notifications, organization-wide search, recent-item access, deleted-item recovery, and a defined web/mobile/installable-client capability matrix (RFP p. 8). These need explicit acceptance coverage; the existence of an RTL page does not prove all generated documents or charts render correctly in Persian.

The RFP expects a broad set of management drafts (including meeting minutes, letters, reports, risk assessments, project progress and service/RFP artifacts; RFP pp. 10–12). Generated content must support interactive editing, approved templates, DOCX/PDF/Excel as applicable, Persian right-to-left layout, AI-generated label, generation date and source list. Missing names, dates, numbers or amounts must be requested rather than invented. Generated items remain drafts until authorized human approval; they must not impersonate an approval or signature.

No complete document-generation, template, export, analytics, or approval workflow was evidenced in the inspected code. Treat these as separate product capabilities with their own data model, permissions and acceptance tests—not as a prompt-only addition to chat.

## 15. Requirement-to-implementation alignment matrix

The primary RFP pages listed are the best available trace references. “Not evidenced” means not found in inspected source/documents; it is not proof that no separate deployment or organizational control exists.

| RFP area | RFP expectation | Current implementation evidence | Status / gap |
|---|---|---|---|
| 2-1 to 2-3: product, users and experience | Organizational management support; defined users and UI capabilities. | Support-bot UI, Persian/RTL and embeddable widget are documented in [README](../README.md). | **Scope decision required / Partial.** Confirm internal-manager vs public support scope, users, clients and deployment boundaries. |
| 2-4: input and processing (p. 8) | Text, speech, audio/file ingestion, text PDF/scanned PDF/Word, editable extraction, metadata and processing status. | Static JSON corpus and synced Didban answers; no complete upload/OCR workflow evidenced. | **Partial / Not evidenced.** Build governed ingestion and extraction or explicitly phase these capabilities. |
| 2-5: system integrations (p. 8) | Approved organizational integrations with access control, exchange history, error handling and duplication prevention. | Read-only Didban API sync is documented and implemented. | **Partial.** No general catalog/gateway or evidence of statistics, portal, correspondence and CRM contracts. |
| 2-6: knowledge creation/management (p. 9) | Link claims to sources, automate categorization, relationships, review proposals, show provenance and prevent unapproved facts becoming official. | FAQ/circular/law JSON and basic source labels. | **Partial.** No governed fact graph, approval flow, source relationship management or formal provenance review evidenced. |
| 2-7: source validity/lifecycle (p. 9) | Upload through processing/review/approval/publication/deactivation; retain versions/audit; exclude invalid sources; revoke within five minutes. | Basic document metadata and local cache; no formal lifecycle/versioning/revocation mechanism found. | **Not evidenced.** High-priority compliance gap. |
| 2-8: chat and documented answers (p. 10) | Scope selection, context continuity, citations with source metadata/page, separate evidence from analysis, uncertainty/conflict handling and source permissions. | Chat history, lexical retrieval, basic source title/type, some low-confidence handoff. | **Partial.** Need permission-aware retrieval, page-level citations, approved precedence and tested groundedness/abstention. |
| 2-9: analytics and reports (pp. 10–11) | Traceable data, deterministic calculations, source/time/unit in tables and charts, periodic reporting. | No RFP-grade statistics/report workflow evidenced. | **Not evidenced.** Implement deterministic calculations and approved API boundary. |
| 2-10: document drafting (pp. 11–12) | Multiple management templates, editable DOCX/PDF/Excel, RTL, AI/source/date labels, no invented required data, human approval. | No complete generation/export/approval workflow evidenced. | **Not evidenced.** Separate draft and approval lifecycle required. |
| 2-11: history and sharing (p. 12) | Searchable 12-month history, user privacy, audited admin access, authorized sharing without privilege escalation. | Local JSON sessions; shared server-side session API. | **Partial.** Identity/ownership, policy, retention/deletion and sharing ACLs not evidenced. |
| 2-12: proactive tracking (pp. 12–13) | Surface conflicts, stale info, commitments, risks, milestones, goals and follow-up actions with authorized human actions. | No complete proactive management workflow evidenced. | **Not evidenced.** Define scope and approval model before implementing. |
| 2-13: roles and access (pp. 13–14) | Individual accounts, 2FA/SSO, role/service/category permissions and scoped admin. | Role/permission types exist; no SSO/2FA or full API enforcement demonstrated. | **Partial / Not evidenced.** Treat as release blocker for protected RFP use. |
| 2-14: model/tools and changeability (pp. 14–15) | Model replacement, controlled tools, no direct data/network or arbitrary execution; explicit operational boundaries. | Provider abstraction and documented no-shell Copilot context; Didban read-only API. | **Partial.** Tool catalog, authorization, approval, data residency and change validation must be formalized. |
| 2-15 to 2-17: security, audit, availability (pp. 15–17) | On-prem/private deployment, protected data, independent audit, SIEM, resilience and performance targets. | Local JSON state and local traces; no production controls or test evidence inspected. | **Not evidenced.** Design, implement and independently verify controls. |
| 2-18 to 2-19: change, pilot and acceptance | Controlled changes and a measurable pilot, including content, citation, permission, abstention, continuity, Persian and security tests. | No RFP acceptance report or test evidence inspected. | **Not evidenced.** Establish test set, release gates, owners and sign-off process. |
| 2-20 to 2-22: deliverables, training, ownership and export (pp. 17–18) | Detailed architecture/plan/configuration, corpus, integrations, templates, pilot evidence, training/support and data portability. | Repository source and developer documentation exist; no complete delivery pack or contract evidence inspected. | **Not evidenced.** Add to implementation and procurement/handover plan. |

## 16. Prioritized implementation task list

Priority is based on risk and dependency, not an estimate of effort. P0 tasks are prerequisites for any real-data pilot; P1 tasks are core RFP capability; P2 tasks expand the management assistant; P3 tasks are later optimizations. Do not use this ordering as a committed schedule until owners, dependencies and scope are approved.

### P0 — Resolve scope and establish the safe foundation

1. **Approve product boundary and user population.** Decide whether this is a manager-only internal assistant, a public support bot, or two products; define user groups, data classes, workspaces, client channels and prohibited use. Resolve differences between the v5 RFP, DRAFT Requirements, and reference HLD.
2. **Approve hosting and model/data policy.** Select an approved deployment boundary and model/provider, document residency and retention, disable unapproved outbound routes, and decide how Didban historical content and its remaining personal-name exposure will be handled.
3. **Implement identity and API-enforced authorization.** Integrate SSO/2FA; derive identity from verified credentials; enforce service, workspace, source-category, session and admin permissions at every route; remove reliance on client-supplied IDs; define CORS, CSRF, rate-limit and token/session controls.
4. **Create the approved knowledge lifecycle.** Implement source/version metadata, upload/extraction states, review, approval, publication, deactivation, audit history and authorization-filtered indexing. Prove deactivation propagation within five minutes.
5. **Make retrieval permission- and validity-aware.** Filter before retrieval/context construction; exclude unpublished/inactive/unauthorized material from snippets, summaries and model context; attach stable provenance and page/section metadata.
6. **Define grounded-answer, abstention and conflict acceptance tests.** Include unsupported questions, stale/inactive sources, contradictions, low retrieval confidence, prompt injection in source text, provider errors, and permission-denied documents. Require source verification, not only lexical score.
7. **Replace production-critical local JSON persistence.** Select durable shared persistence for sessions, requests, configuration and workflow state; define user ownership, 12-month history behavior, encryption, concurrency and migration.
8. **Implement independent audit and security gates.** Capture actor, policy decision, source versions, provider/model, tool calls, errors, approval and correlation IDs; protect integrity, meet retention and SIEM requirements; review every API for unauthorized access.
9. **Freeze pilot acceptance and operational targets.** Define exact latency measurement, meaningful first response, availability window, agreed concurrency, daily backup, RPO/RTO, five-minute revocation and zero unauthorized access tests.

### P1 — Complete the RFP’s core assistant capabilities

1. **Build governed file ingestion.** Support agreed file types, OCR for scanned Persian PDFs, editable extraction, page mapping, status/error visibility, duplicate checks and safe file handling.
2. **Implement source-precise citations and conflict handling.** Return title/type/number/issuer/version/date/page or section; show competing sources and “human review required” when approved precedence cannot resolve a conflict.
3. **Create the approved service/tool catalog and gateway.** Register named read-only APIs with scopes, typed schemas, rate limits, timeouts, audit, retries and owners; prevent direct LLM-to-database or arbitrary network calls.
4. **Separate official statistics from model analysis.** Perform calculations deterministically; show formulas, input values, unit, period, source service and effective time.
5. **Deliver safe human review and handoff.** Define which outputs require review, assignment/approval authority, queue visibility, escalation, audit and failure behavior.
6. **Deliver document drafting and export.** Start with the highest-priority templates; use approved templates, RTL rendering, AI/source/date labels, completeness checks and explicit human approval before official distribution.
7. **Build versioned evaluation and monitoring.** Score retrieval, citation correctness, groundedness, permissions, Persian quality, refusal, provider/model regressions, latency and user feedback. Keep human-labeled data and release thresholds.
8. **Implement backup, recovery and operations.** Automate encrypted daily backups; rehearse restores and disaster recovery; define deploy/rollback, model changes, incident handling, monitoring and support.

### P2 — Add management workflows and productivity

1. Add authorized search across records, conversations, evidence and management artifacts.
2. Add structured action/decision/risk/commitment extraction with source links and explicit human accept/edit/reject actions.
3. Add goal and progress indicators only where source data, calculation rules, owner and update cadence are approved.
4. Add notifications, recent-item access, deleted-item restore and required Jalali date behavior.
5. Add meeting, correspondence, project progress and risk-report templates in the priority agreed by managers.
6. Add organization-approved sharing and export with permission-preserving links and auditable access.

### P3 — Improve efficiency after measured pilot success

1. Compare lexical, hybrid and vector retrieval/reranking on a Persian evaluation set; adopt only a measured improvement.
2. Add conversation summarization or longer-term memory only after access boundaries, retention, deletion and accuracy are evaluated.
3. Expand client packaging/mobile/installable options after the RFP client matrix is approved.
4. Expand agent autonomy only through explicit threat modeling, approval, feature flags, evaluations and rollback criteria.

## 17. Pilot, verification, and acceptance plan

Before pilot, create an approved test corpus with known current, historical, inactive, unpublished, conflicting, restricted and missing-evidence cases. Include role-specific test accounts and approved tool/API test doubles. The DRAFT requirements cite a **≥90% content-test gate**; confirm its denominator, sample construction and scoring method with the RFP owner before treating it as binding.

| Test dimension | Minimum evidence to collect |
|---|---|
| Answer quality and citations | Human-reviewed expected answers; factual-claim-to-source mapping; citation correctness; document version and page/section correctness. |
| Access control | Negative tests for every role/service/category; prove unauthorized source content never reaches the prompt or API response; target zero unauthorized disclosures. |
| Abstention and conflict | Missing evidence, insufficient evidence, stale, revoked, contradictory and historical-only cases; verify explicit uncertainty/human-review behavior. |
| Tool safety | Only cataloged tools; denied user/service; malformed arguments; timeout/rate limit; deterministic calculation and audit completeness. |
| Conversation continuity/privacy | Context preserved for the same authorized user; cross-user and cross-workspace history isolation; retention and administrator access audit. |
| Persian and documents | RTL chat, Jalali dates where required, OCR and extracted text correction, source rendering, generated file labels and DOCX/PDF/Excel formatting. |
| Reliability/performance | Defined load profile; meaningful first response ≤10s; final response ≤30s; monthly availability measurement; provider outage behavior. |
| Knowledge lifecycle | Publish/revise/deactivate, historical audit, retrieval exclusion and observed revocation ≤5 minutes. |
| Recovery/security | Security test completion, backup restore, RPO ≤24h and RTO ≤4h evidence; no unresolved critical/high-risk pilot blockers under the approved policy. |

The primary RFP’s pilot and deliverable requirements should be converted into a signed acceptance matrix with test owner, evidence location, pass/fail rule and release authority. A successful demonstration alone is not proof of availability, security or recovery targets.

## 18. Open decisions and assumptions register

| ID | Decision / assumption | Needed from | Why it blocks or changes design |
|---|---|---|---|
| D-01 | Is the product an internal manager assistant, a public support bot, or separate products? | Business owner / RFP owner | Determines identity, allowed users, public access, data and client boundaries. |
| D-02 | Which document is contractual where v5 RFP, DRAFT Requirements and Ferdosi HLD differ? | Procurement / RFP owner | Prevents a draft or proposal from being treated as an approved requirement. |
| D-03 | Which initial manager roles, service permissions, workspaces and source categories are required? | Business and security owners | Needed to implement and test least-privilege access. |
| D-04 | Which hosting location, LLM provider/model and outbound endpoints are approved? | IT/security/data owners | Controls privacy, deployment, network and procurement decisions. |
| D-05 | Which official systems/APIs are in Phase 1, who owns them, and what contracts/credentials are available? | Integration owners | Required to design a safe tool gateway and measurable data freshness. |
| D-06 | What is the approved source precedence rule for conflicts and document validity? | Knowledge governance owner | A newer date alone is not always authoritative; conflict behavior requires policy. |
| D-07 | Which document templates and management workflows are mandatory for pilot? | Manager representatives | Controls document generation scope and human approval path. |
| D-08 | Confirm concurrency, user population, response-time measurement and acceptance-test scoring. | RFP owner / operations | Draft figures and ≥90% gate need confirmed test definitions. |
| D-09 | Confirm retention, sharing, deletion, admin visibility and SIEM event/retention policy. | Security/privacy/legal | Determines data model, audit, export and user-facing controls. |
| D-10 | Confirm exact web/mobile/installable-client and Jalali-date requirements. | Business / UX | Avoids assuming a responsive web app satisfies every client requirement. |

## 19. HLD package still required for implementation approval

This assessment supplies a first-pass architecture and gaps, but a reviewable implementation HLD still needs these approved companion artifacts:

1. **System context and scope:** named users, external systems, trust boundaries, environments, exclusions and agreed phase boundary.
2. **Architecture diagrams:** deployment/topology, component/service, network/security zones, data-flow and sequence diagrams for chat, ingestion, tool calls, approvals, handoff and revocation.
3. **Identity and authorization design:** SSO/2FA flows, claims/roles, permission model, policy enforcement points and negative-test matrix.
4. **Knowledge/data design:** source metadata schema, lifecycle state machine, versioning, retention, data classification, encryption, deletion, export and migration.
5. **AI/RAG design:** model/provider options, Persian retrieval strategy, prompt/context boundaries, source/citation contract, abstention/conflict rules, tool catalog and human approval boundaries.
6. **Integration contracts:** OpenAPI/schema details, owners, credentials flow, read/write limits, timeouts, retry/idempotency and error/logging behavior for each approved system.
7. **Non-functional design:** agreed load profile, availability calculation, latency definitions, scaling limits, backup/restore, RPO/RTO, monitoring, alerting and disaster recovery.
8. **Threat model and security review:** data-flow threats, prompt injection, retrieval poisoning, access-control bypass, sensitive-data leakage, tool misuse and supply-chain/deployment risks.
9. **Test and acceptance plan:** labeled RAG/content set, permission tests, security tests, performance baselines, pilot gates, owners and retained evidence.
10. **Deployment and handover package:** environment configuration, secret/key ownership, release/rollback, operator/admin/user guides, training, warranty, support and portable data export.

## 20. Final recommendation

Keep the current project as an MVP foundation, but do not describe it as RFP-compliant or production-ready based on the inspected code. The first architectural gate is the scope and trust-boundary decision, especially internal manager access versus the existing embeddable support-bot experience. Then implement identity/API authorization, governed knowledge lifecycle, permission-aware grounded retrieval, durable storage and independent audit before a real-data pilot.

Adopt the Ferdosi HLD’s layered pattern only after stakeholder and security review. Use the book’s agentic principles to make the assistant more controlled and verifiable—not simply more autonomous. The first release should prefer narrow workflows, read-only approved tools, explicit citations, abstention and human approval for official outputs.

## Appendix A. Evidence links

- Project overview and declared MVP boundaries: [README.md](../README.md)
- Chat orchestration, providers, handoff, response persistence and trace: [src/app/api/chat/route.ts](../src/app/api/chat/route.ts)
- Lexical retrieval, confidence heuristic and source rendering: [src/lib/rag.ts](../src/lib/rag.ts)
- JSON knowledge loader and source metadata mapping: [src/lib/knowledge.ts](../src/lib/knowledge.ts)
- Local JSON session storage: [src/lib/store.ts](../src/lib/store.ts)
- Role and permission definitions: [src/lib/roles.ts](../src/lib/roles.ts)
- Knowledge listing API and app-ID scoping: [src/app/api/knowledge/route.ts](../src/app/api/knowledge/route.ts)
- Handoff queue API: [src/app/api/handoff/route.ts](../src/app/api/handoff/route.ts)
- Didban read-only source synchronization: [src/lib/didban-sources.ts](../src/lib/didban-sources.ts)
- Agent trace persistence: [src/lib/agent-trace.ts](../src/lib/agent-trace.ts)
- Book-aligned assessment: [agentic-ai-assessment/README.md](../agentic-ai-assessment/README.md)

## Appendix B. Primary source page map

| Topic | Primary source location |
|---|---|
| Product and user-facing capabilities; input and integration expectations | Behzisti RFP, pp. 7–8 |
| Knowledge management, validity lifecycle, documented chat and citations | Behzisti RFP, pp. 9–10 |
| Analytics, reports, drafting and output requirements | Behzisti RFP, pp. 10–12 |
| Conversation history and proactive follow-up | Behzisti RFP, pp. 12–13 |
| Scope, users, access/security and approved tools | Behzisti RFP, pp. 13–16 |
| NFRs, deliverables, training/support and data ownership/export | Behzisti RFP, pp. 16–18 |
| Proposed layered architecture, request flow, identity/session and knowledge/RAG design | Ferdosi HLD v2.0, pp. 1–9 |
| Manager-user assumptions, permission model, Phase 1 tool constraints and draft acceptance expectations | Requirements DRAFT, pp. 3–16 |
