# P1-10 — Secure human handoff

## Binding
SSO user ↔ `LiveAgent` via matching **email** (preferred), then id / personalCode.

Mock SSO links:
| Mock key | Email | Seed agent | Role |
|---|---|---|---|
| `manager` | `mock.manager@behzisti.local` | `agent-omid` | admin |
| `agent` | `mock.agent@behzisti.local` | `agent-reza` | agent |

## Permissions (`MemberAccess`)
| Action | Permission | Extra |
|---|---|---|
| GET queue | `viewQueue` | Scoped to operator; full `all` only for admin / manageDepartment / manageSettings |
| claim | `claimConversation` | Always binds to **authenticated** agent (client `agentId` ignored) |
| assign | `assignConversation` | |
| reply / close | `replyConversation` / `closeConversation` | Owner **or** supervisor/admin |
| routing settings | `manageSettings` | |
| departments | `manageDepartment` | |
| teams / agents | `manageTeam` | Self online toggle allowed |

## After-hours
When `businessHours.enabled`, claim/assign are blocked unless the operator has `manageSettings`.

## End-user path
`POST /api/handoff` with `action=request` remains unauthenticated (public widget).
