import type {
  Department,
  KnowledgeShareTarget,
  LiveAgent,
  Team,
} from "@/lib/types";
import type { AgentRole } from "@/lib/types";
import { ROLE_LABELS_FA } from "@/lib/roles";
import type { SsoDirectoryUser } from "@/lib/sso/directory";
import type { UploadedKnowledgeItem } from "@/lib/knowledge-uploads";

export type ShareColumnSummary = {
  departments: string[];
  orgLevels: string[];
  roles: string[];
  teams: string[];
  users: string[];
};

export type UploadWithShareColumns = UploadedKnowledgeItem & {
  shareColumns: ShareColumnSummary;
};

function uniq(values: Array<string | undefined | null>): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    const text = String(value || "").trim();
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(text);
  }
  return out;
}

function roleFa(role?: string | null) {
  if (!role) return "";
  const key = role as AgentRole;
  return ROLE_LABELS_FA[key] || role;
}

function shareLabel(share: KnowledgeShareTarget) {
  return String(share.label || share.id || "").trim();
}

/**
 * Build table column values from explicit share targets + directory/routing
 * metadata of shared people (so user shares also fill role/dept/team).
 */
export function buildShareColumns(
  shares: KnowledgeShareTarget[] | undefined,
  ctx: {
    directory: SsoDirectoryUser[];
    agents: LiveAgent[];
    teams: Team[];
    departments: Department[];
  },
): ShareColumnSummary {
  const list = shares || [];
  const dirByKey = new Map<string, SsoDirectoryUser>();
  for (const u of ctx.directory) {
    for (const k of [u.key, u.userName, u.email, u.id, u.personalCode]) {
      const n = String(k || "")
        .trim()
        .toLowerCase();
      if (n) dirByKey.set(n, u);
    }
  }
  const agentByKey = new Map<string, LiveAgent>();
  for (const a of ctx.agents) {
    for (const k of [a.id, a.email, a.name]) {
      const n = String(k || "")
        .trim()
        .toLowerCase();
      if (n) agentByKey.set(n, a);
    }
  }
  const deptName = new Map(
    ctx.departments.map((d) => [d.id, d.name] as const),
  );
  const teamName = new Map(ctx.teams.map((t) => [t.id, t.name] as const));

  const departments: string[] = [];
  const orgLevels: string[] = [];
  const roles: string[] = [];
  const teams: string[] = [];
  const users: string[] = [];

  for (const share of list) {
    if (share.type === "all") {
      users.push(shareLabel(share) || "همه کاربران");
    } else if (share.type === "department") {
      departments.push(shareLabel(share) || deptName.get(share.id) || share.id);
    } else if (share.type === "org_node") {
      orgLevels.push(shareLabel(share) || share.id);
    } else if (share.type === "role") {
      roles.push(roleFa(share.id) || shareLabel(share));
    } else if (share.type === "team") {
      teams.push(shareLabel(share) || teamName.get(share.id) || share.id);
    } else if (share.type === "user") {
      const key = String(share.id || "")
        .trim()
        .toLowerCase();
      const person = dirByKey.get(key);
      const agent = agentByKey.get(key);
      users.push(
        shareLabel(share) ||
          person?.displayName ||
          person?.userName ||
          agent?.name ||
          share.id,
      );
      if (person?.assignedRole) roles.push(roleFa(person.assignedRole));
      else if (agent?.role) roles.push(roleFa(agent.role));

      const deptId = person?.departmentId || agent?.departmentId;
      if (deptId) departments.push(deptName.get(deptId) || deptId);

      const teamIds = new Set<string>();
      if (agent?.teamId) teamIds.add(agent.teamId);
      for (const t of ctx.teams) {
        const members = [...(t.memberIds || []), ...(t.adminIds || [])].map(
          (m) => m.toLowerCase(),
        );
        if (members.includes(key)) teamIds.add(t.id);
      }
      for (const id of teamIds) teams.push(teamName.get(id) || id);
    }
  }

  return {
    departments: uniq(departments),
    orgLevels: uniq(orgLevels),
    roles: uniq(roles),
    teams: uniq(teams),
    users: uniq(users),
  };
}

export function withShareColumns(
  items: UploadedKnowledgeItem[],
  ctx: {
    directory: SsoDirectoryUser[];
    agents: LiveAgent[];
    teams: Team[];
    departments: Department[];
  },
): UploadWithShareColumns[] {
  return items.map((item) => ({
    ...item,
    shareColumns: buildShareColumns(item.shares, ctx),
  }));
}
