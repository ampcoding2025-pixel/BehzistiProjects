import type {
  AccessPermission,
  AgentRole,
  BusinessHours,
  ChatSession,
  LiveAgent,
  MemberAccess,
} from "./types";
import type { AuthSessionRecord, AuthUser } from "./sso/types";
import { getRoutingStore, upsertAgent } from "./routing";
import { accessForRole } from "./roles";

export type OperatorContext = {
  user: AuthUser | null;
  agent: LiveAgent | null;
  bypassed: boolean;
  access: MemberAccess | null;
};

function norm(value?: string | null): string {
  return (value || "").trim().toLowerCase();
}

/** Map SSO user → LiveAgent by email, personalCode, or id. */
export function findAgentForUser(
  user: AuthUser | null | undefined,
  agents: LiveAgent[],
): LiveAgent | null {
  if (!user) return null;
  const email = norm(user.email);
  const personal = norm(user.personalCode);
  const national = norm(user.nationalCode);
  const id = norm(user.id);
  const userName = norm(user.userName);

  const active = agents.filter((a) => !a.deleted);
  return (
    active.find((a) => email && norm(a.email) === email) ||
    active.find((a) => personal && norm(a.id) === personal) ||
    active.find((a) => national && norm(a.id) === national) ||
    active.find((a) => userName && norm(a.id) === userName) ||
    active.find((a) => id && norm(a.id) === id) ||
    active.find((a) => userName && norm(a.email?.split("@")[0]) === userName) ||
    null
  );
}

export function buildOperatorContext(
  auth: { session: AuthSessionRecord | null; bypassed: boolean },
  agents: LiveAgent[],
): OperatorContext {
  const user = auth.session?.user ?? null;
  const agent = findAgentForUser(user, agents);
  return {
    user,
    agent,
    bypassed: auth.bypassed,
    access: agent?.access ?? null,
  };
}

/**
 * Ensure SSO principal has a LiveAgent row so RBAC permissions apply.
 * Default role is viewer until an admin assigns a stronger role.
 */
export async function ensureAgentForSsoUser(
  user: AuthUser,
  opts?: { defaultRole?: AgentRole },
): Promise<LiveAgent> {
  const store = await getRoutingStore();
  const existing = findAgentForUser(user, store.agents);
  if (existing) return existing;

  const dept =
    store.departments.find((d) => !d.id.startsWith("tmp")) || store.departments[0];
  const team =
    store.teams.find((t) => t.departmentId === dept?.id) || store.teams[0];
  if (!dept || !team) {
    throw new Error("NO_DEPARTMENT_OR_TEAM");
  }

  const agentId =
    (user.personalCode || user.userName || user.nationalCode || user.id || "").trim() ||
    `sso-${user.id}`;
  const role = opts?.defaultRole || "viewer";
  const next = await upsertAgent({
    id: agentId,
    name: user.displayName || agentId,
    departmentId: dept.id,
    teamId: team.id,
    email: user.email || `${agentId}@behzisti.local`,
    online: true,
    role,
    access: accessForRole(role),
    deleted: false,
  });
  return findAgentForUser(user, next.agents) || next.agents.find((a) => a.id === agentId)!;
}

export function hasPermission(
  op: OperatorContext,
  permission: AccessPermission,
): boolean {
  if (op.bypassed && !op.agent) {
    // Local AUTH_REQUIRED=false only — still prefer linked agents when present
    return true;
  }
  return Boolean(op.access?.[permission]);
}

/** Owner, or elevated roles that may supervise the conversation. */
export function canActOnSession(op: OperatorContext, session: ChatSession): boolean {
  if (op.bypassed && !op.agent) return true;
  if (!op.agent) return false;
  if (session.agentId && session.agentId === op.agent.id) return true;
  if (op.agent.role === "admin" || op.agent.role === "supervisor") return true;
  return Boolean(op.access?.assignConversation);
}

const DAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;

/** Returns true when hours are disabled or current local time is inside the window. */
export function isWithinBusinessHours(
  hours: BusinessHours | undefined,
  now = new Date(),
): boolean {
  if (!hours?.enabled) return true;
  const tz = hours.timezone || "Asia/Tehran";
  let weekday: (typeof DAY_KEYS)[number];
  let hm: string;
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: tz,
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(now);
    const wd = parts.find((p) => p.type === "weekday")?.value?.toLowerCase() || "";
    const hour = parts.find((p) => p.type === "hour")?.value || "00";
    const minute = parts.find((p) => p.type === "minute")?.value || "00";
    hm = `${hour.padStart(2, "0")}:${minute.padStart(2, "0")}`;
    const map: Record<string, (typeof DAY_KEYS)[number]> = {
      sun: "sun",
      mon: "mon",
      tue: "tue",
      wed: "wed",
      thu: "thu",
      fri: "fri",
      sat: "sat",
    };
    weekday = map[wd.slice(0, 3)] || "sun";
  } catch {
    return true;
  }

  const day = hours.days[weekday];
  if (!day?.enabled) return false;
  return hm >= day.start && hm <= day.end;
}
