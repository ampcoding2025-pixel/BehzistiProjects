import {
  ensureTeamForDepartment,
  getRoutingStore,
  upsertAgent,
} from "@/lib/routing";
import { findAgentForUser } from "@/lib/operator-authz";
import { accessForRole } from "@/lib/roles";
import { clampToPlatformAdmin } from "@/lib/platform-admin";
import {
  listSsoDirectoryUsers,
  type SsoDirectoryUser,
} from "@/lib/sso/directory";
import type { AgentRole, LiveAgent } from "@/lib/types";
import type { AuthUser } from "@/lib/sso/types";

function directoryAsAuthUser(user: SsoDirectoryUser): AuthUser {
  return {
    id: user.id,
    userName: user.userName,
    personalCode: user.personalCode,
    nationalCode: user.nationalCode,
    email: user.email,
    displayName: user.displayName,
    mobile: user.mobile,
    loginMethod: "sso",
    loggedInAt: user.lastLoginAt,
  };
}

function identityKeys(user: SsoDirectoryUser): string[] {
  return [user.key, user.userName, user.nationalCode, user.personalCode, user.id].filter(
    (value): value is string => Boolean(value && value.trim()),
  );
}

function accessMatchesRole(agent: LiveAgent, role: AgentRole): boolean {
  const expected = accessForRole(role);
  return (Object.keys(expected) as Array<keyof typeof expected>).every(
    (key) => Boolean(agent.access?.[key]) === Boolean(expected[key]),
  );
}

/**
 * Create or update the LiveAgent that login/RBAC actually reads.
 * Directory approval alone does not grant role permissions.
 */
export async function provisionApprovedUserAgent(
  user: SsoDirectoryUser,
  role: AgentRole,
  departmentId?: string,
): Promise<LiveAgent> {
  const safeRole = clampToPlatformAdmin(role, identityKeys(user));
  const routing = await getRoutingStore();
  const requestedDept =
    departmentId || user.departmentId || user.requestedDepartmentId || "";
  const department =
    routing.departments.find((d) => d.id === requestedDept) ||
    routing.departments.find((d) =>
      routing.teams.some((t) => t.departmentId === d.id),
    ) ||
    routing.departments[0];
  if (!department) throw new Error("DEPARTMENT_NOT_FOUND");

  const existing = findAgentForUser(directoryAsAuthUser(user), routing.agents);
  const teamInDept = existing
    ? routing.teams.find(
        (t) => t.id === existing.teamId && t.departmentId === department.id,
      )
    : undefined;
  const ensured = teamInDept
    ? { team: teamInDept, departmentId: department.id }
    : await ensureTeamForDepartment(department.id);

  const agentId = existing?.id || user.key;
  const email =
    existing?.email || user.email || `${user.key}@behzisti.local`;
  const unchanged =
    existing &&
    !existing.deleted &&
    existing.role === safeRole &&
    existing.departmentId === ensured.departmentId &&
    existing.teamId === ensured.team.id &&
    accessMatchesRole(existing, safeRole);
  if (unchanged && existing) return existing;

  const next = await upsertAgent({
    id: agentId,
    name: user.displayName || existing?.name || agentId,
    departmentId: ensured.departmentId,
    teamId: ensured.team.id,
    email,
    online: existing?.online ?? true,
    deleted: false,
    role: safeRole,
    access: accessForRole(safeRole),
  });
  const saved =
    next.agents.find((a) => a.id === agentId) ||
    findAgentForUser(directoryAsAuthUser(user), next.agents);
  if (!saved) throw new Error("AGENT_PROVISION_FAILED");
  return saved;
}

let syncInflight: Promise<void> | null = null;

/** Re-apply approved directory roles onto LiveAgent rows. */
export async function syncApprovedUsersIntoRouting(): Promise<void> {
  if (syncInflight) return syncInflight;
  syncInflight = (async () => {
    const users = await listSsoDirectoryUsers();
    for (const user of users) {
      if (user.approvalStatus !== "approved") continue;
      const role = user.assignedRole || "viewer";
      try {
        await provisionApprovedUserAgent(user, role, user.departmentId);
      } catch (err) {
        console.error("[approved-agent-sync]", user.key, err);
      }
    }
  })().finally(() => {
    syncInflight = null;
  });
  return syncInflight;
}
