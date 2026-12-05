import { mkdir, readFile, rename, writeFile } from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";
import type {
  AgentRole,
  BusinessHours,
  ChatSession,
  Department,
  DistributionMode,
  LiveAgent,
  MemberAccess,
  RoutingSettings,
  Team,
} from "./types";
import { accessForRole, normalizeAccess, normalizeRole } from "./roles";
import { listSessions } from "./store";

const DEFAULT_BUSINESS_HOURS: BusinessHours = {
  enabled: false,
  timezone: "Asia/Tehran",
  days: {
    sat: { enabled: true, start: "08:00", end: "16:00" },
    sun: { enabled: true, start: "08:00", end: "16:00" },
    mon: { enabled: true, start: "08:00", end: "16:00" },
    tue: { enabled: true, start: "08:00", end: "16:00" },
    wed: { enabled: true, start: "08:00", end: "16:00" },
    thu: { enabled: true, start: "08:00", end: "14:00" },
    fri: { enabled: false, start: "08:00", end: "16:00" },
  },
};

function withRole(
  agent: Omit<LiveAgent, "role" | "access"> & {
    role?: AgentRole;
    access?: Partial<MemberAccess>;
    email?: string;
    deleted?: boolean;
  },
): LiveAgent {
  const role = normalizeRole(agent.role);
  return {
    ...agent,
    email: agent.email?.trim() || undefined,
    deleted: Boolean(agent.deleted),
    role,
    access: normalizeAccess(agent.access ?? accessForRole(role)),
  };
}

const RUNTIME = path.join(process.cwd(), "data", "runtime");
const ROUTING_FILE = path.join(RUNTIME, "routing.json");

export type RoutingStore = {
  settings: RoutingSettings;
  departments: Department[];
  teams: Team[];
  agents: LiveAgent[];
};

const DEFAULT_MAX_OPEN_CHATS = 5;

export function normalizeDistributionMode(mode?: string): DistributionMode {
  if (mode === "least_loaded" || mode === "automatic") return "least_loaded";
  if (mode === "manual_only") return "manual_only";
  // legacy "manual" → shared queue (operators claim from waiting)
  if (mode === "shared_queue" || mode === "manual") return "shared_queue";
  return "shared_queue";
}

export function normalizeMaxOpenChats(value?: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_MAX_OPEN_CHATS;
  return Math.min(50, Math.max(1, Math.round(value)));
}

const DEFAULT_STORE: RoutingStore = {
  settings: {
    distributionMode: "shared_queue",
    maxOpenChatsPerAgent: DEFAULT_MAX_OPEN_CHATS,
    businessHours: DEFAULT_BUSINESS_HOURS,
  },
  departments: [
    {
      id: "dept-it",
      name: "پشتیبانی سامانه‌ها",
      description: "مشکلات فنی، ورود، دسترسی و سامانه‌های سازمانی",
    },
    {
      id: "dept-social",
      name: "امور مددجویی",
      description: "خدمات مددکاری، مستمری و پرونده‌های اجتماعی",
    },
    {
      id: "dept-legal",
      name: "حقوقی و بخشنامه‌ها",
      description: "قوانین، ضوابط و بخشنامه‌های سازمانی",
    },
  ],
  teams: [
    { id: "team-it-l1", departmentId: "dept-it", name: "سطح یک سامانه‌ها" },
    { id: "team-it-l2", departmentId: "dept-it", name: "سطح دو تخصصی" },
    { id: "team-social-pension", departmentId: "dept-social", name: "مستمری و کمک‌هزینه" },
    { id: "team-social-case", departmentId: "dept-social", name: "پرونده‌های مددکاری" },
    { id: "team-legal-circular", departmentId: "dept-legal", name: "بخشنامه‌ها" },
    { id: "team-legal-law", departmentId: "dept-legal", name: "قوانین و ضوابط" },
  ],
  agents: [
    withRole({
      id: "agent-sara",
      name: "سارا محمدی",
      departmentId: "dept-it",
      teamId: "team-it-l1",
      email: "sara.mohammadi@behzisti.local",
      online: true,
      role: "supervisor",
    }),
    withRole({
      id: "agent-reza",
      name: "رضا کریمی",
      departmentId: "dept-it",
      teamId: "team-it-l2",
      /** Linked to Mock SSO user key `agent` */
      email: "mock.agent@behzisti.local",
      online: true,
      role: "agent",
    }),
    withRole({
      id: "agent-neda",
      name: "ندا احمدی",
      departmentId: "dept-social",
      teamId: "team-social-pension",
      email: "neda.ahmadi@behzisti.local",
      online: true,
      role: "agent",
    }),
    withRole({
      id: "agent-amir",
      name: "امیر حسینی",
      departmentId: "dept-social",
      teamId: "team-social-case",
      email: "amir.hosseini@behzisti.local",
      online: false,
      role: "viewer",
    }),
    withRole({
      id: "agent-leila",
      name: "لیلا رضایی",
      departmentId: "dept-legal",
      teamId: "team-legal-circular",
      email: "leila.rezaei@behzisti.local",
      online: true,
      role: "supervisor",
    }),
    withRole({
      id: "agent-omid",
      name: "امید نوری",
      departmentId: "dept-legal",
      teamId: "team-legal-law",
      /** Linked to Mock SSO user key `manager` */
      email: "mock.manager@behzisti.local",
      online: true,
      role: "admin",
    }),
  ],
};

const SEED_AGENT_EMAILS: Record<string, string> = {
  "agent-reza": "mock.agent@behzisti.local",
  "agent-omid": "mock.manager@behzisti.local",
  "agent-sara": "sara.mohammadi@behzisti.local",
  "agent-neda": "neda.ahmadi@behzisti.local",
  "agent-amir": "amir.hosseini@behzisti.local",
  "agent-leila": "leila.rezaei@behzisti.local",
};

function normalizeStore(parsed: Partial<RoutingStore>): RoutingStore {
  const departments = parsed.departments?.length
    ? parsed.departments
    : DEFAULT_STORE.departments;
  const teams = parsed.teams?.length ? parsed.teams : DEFAULT_STORE.teams;
  const agentsSource = parsed.agents?.length ? parsed.agents : DEFAULT_STORE.agents;
  return {
    settings: {
      distributionMode: normalizeDistributionMode(parsed.settings?.distributionMode),
      maxOpenChatsPerAgent: normalizeMaxOpenChats(parsed.settings?.maxOpenChatsPerAgent),
      businessHours: {
        ...DEFAULT_BUSINESS_HOURS,
        ...(parsed.settings?.businessHours || {}),
        days: {
          ...DEFAULT_BUSINESS_HOURS.days,
          ...(parsed.settings?.businessHours?.days || {}),
        },
      },
    },
    departments,
    teams,
    agents: agentsSource.map((agent) =>
      withRole({
        ...agent,
        email: agent.email || SEED_AGENT_EMAILS[agent.id],
      }),
    ),
  };
}

async function ensureRouting(): Promise<RoutingStore> {
  await mkdir(RUNTIME, { recursive: true });
  try {
    const raw = await readFile(ROUTING_FILE, "utf8");
    const parsed = JSON.parse(raw) as Partial<RoutingStore>;
    const normalized = normalizeStore(parsed);
    // Persist migration when role/access were missing.
    await atomicWrite(ROUTING_FILE, normalized);
    return normalized;
  } catch {
    await atomicWrite(ROUTING_FILE, DEFAULT_STORE);
    return structuredClone(DEFAULT_STORE);
  }
}

async function atomicWrite(file: string, data: RoutingStore) {
  await mkdir(RUNTIME, { recursive: true });
  const tmp = path.join(RUNTIME, `routing-${randomUUID()}.tmp`);
  await writeFile(tmp, JSON.stringify(data, null, 2), "utf8");
  await rename(tmp, file);
}

async function saveRouting(store: RoutingStore) {
  await atomicWrite(ROUTING_FILE, store);
}

export async function getRoutingStore(): Promise<RoutingStore> {
  return ensureRouting();
}

export async function getDistributionMode(): Promise<DistributionMode> {
  const store = await ensureRouting();
  return store.settings.distributionMode;
}

export async function setDistributionMode(mode: DistributionMode): Promise<RoutingStore> {
  const store = await ensureRouting();
  store.settings.distributionMode = normalizeDistributionMode(mode);
  await saveRouting(store);
  return store;
}

export async function setMaxOpenChatsPerAgent(max: number): Promise<RoutingStore> {
  const store = await ensureRouting();
  store.settings.maxOpenChatsPerAgent = normalizeMaxOpenChats(max);
  await saveRouting(store);
  return store;
}

export async function setBusinessHours(hours: BusinessHours): Promise<RoutingStore> {
  const store = await ensureRouting();
  store.settings.businessHours = {
    ...DEFAULT_BUSINESS_HOURS,
    ...hours,
    days: {
      ...DEFAULT_BUSINESS_HOURS.days,
      ...(hours.days || {}),
    },
  };
  await saveRouting(store);
  return store;
}

export async function upsertDepartment(
  input: Partial<Department> & { name: string },
): Promise<RoutingStore> {
  const store = await ensureRouting();
  const memberIds = Array.isArray(input.memberIds)
    ? [...new Set(input.memberIds.filter(Boolean))]
    : undefined;
  const aiEnabled =
    typeof input.aiEnabled === "boolean" ? input.aiEnabled : undefined;

  if (input.id) {
    const idx = store.departments.findIndex((d) => d.id === input.id);
    if (idx >= 0) {
      store.departments[idx] = {
        ...store.departments[idx],
        name: input.name.trim(),
        description:
          input.description?.trim() || store.departments[idx].description,
        aiEnabled: aiEnabled ?? store.departments[idx].aiEnabled ?? true,
        memberIds: memberIds ?? store.departments[idx].memberIds ?? [],
      };
    }
  } else {
    const id = randomUUID();
    store.departments.push({
      id,
      name: input.name.trim(),
      description: input.description?.trim(),
      aiEnabled: aiEnabled ?? true,
      memberIds: memberIds ?? [],
    });
    // Ensure a default team exists so members can be assigned later.
    if (!store.teams.some((t) => t.departmentId === id)) {
      store.teams.push({
        id: randomUUID(),
        departmentId: id,
        name: "تیم پیش‌فرض",
      });
    }
  }
  await saveRouting(store);
  return store;
}

export async function upsertTeam(
  input: Partial<Team> & { name: string; departmentId: string },
): Promise<RoutingStore> {
  const store = await ensureRouting();
  if (!store.departments.some((d) => d.id === input.departmentId)) {
    throw new Error("DEPARTMENT_NOT_FOUND");
  }
  if (input.id) {
    const idx = store.teams.findIndex((t) => t.id === input.id);
    if (idx >= 0) {
      store.teams[idx] = {
        ...store.teams[idx],
        name: input.name.trim(),
        departmentId: input.departmentId,
        description: input.description?.trim() || store.teams[idx].description,
      };
    }
  } else {
    store.teams.push({
      id: randomUUID(),
      departmentId: input.departmentId,
      name: input.name.trim(),
      description: input.description?.trim(),
    });
  }
  await saveRouting(store);
  return store;
}

export async function upsertAgent(
  input: {
    id?: string;
    name: string;
    departmentId: string;
    teamId: string;
    email?: string;
    online?: boolean;
    role?: AgentRole;
    access?: Partial<MemberAccess>;
    deleted?: boolean;
  },
): Promise<RoutingStore> {
  const store = await ensureRouting();
  const team = store.teams.find((t) => t.id === input.teamId);
  if (!team || team.departmentId !== input.departmentId) {
    throw new Error("TEAM_NOT_FOUND");
  }
  if (input.id) {
    const idx = store.agents.findIndex((a) => a.id === input.id);
    if (idx >= 0) {
      const role = normalizeRole(input.role ?? store.agents[idx].role);
      const access =
        input.access != null
          ? normalizeAccess(input.access)
          : input.role
            ? accessForRole(role)
            : normalizeAccess(store.agents[idx].access);
      store.agents[idx] = {
        ...store.agents[idx],
        name: input.name.trim(),
        departmentId: input.departmentId,
        teamId: input.teamId,
        email: input.email !== undefined ? input.email.trim() || undefined : store.agents[idx].email,
        online: input.online ?? store.agents[idx].online,
        deleted: input.deleted ?? store.agents[idx].deleted,
        role,
        access,
      };
    }
  } else {
    const role = normalizeRole(input.role);
    store.agents.push(
      withRole({
        id: randomUUID(),
        name: input.name.trim(),
        departmentId: input.departmentId,
        teamId: input.teamId,
        email: input.email,
        online: input.online ?? true,
        deleted: false,
        role,
        access: input.access,
      }),
    );
  }
  await saveRouting(store);
  return store;
}

export async function setAgentDeleted(agentId: string, deleted: boolean): Promise<RoutingStore> {
  const store = await ensureRouting();
  const agent = store.agents.find((a) => a.id === agentId);
  if (!agent) throw new Error("AGENT_NOT_FOUND");
  agent.deleted = deleted;
  if (deleted) agent.online = false;
  await saveRouting(store);
  return store;
}

export async function setAgentOnline(agentId: string, online: boolean): Promise<RoutingStore> {
  const store = await ensureRouting();
  const agent = store.agents.find((a) => a.id === agentId);
  if (!agent) throw new Error("AGENT_NOT_FOUND");
  agent.online = online;
  await saveRouting(store);
  return store;
}

export function resolveOrgLabels(
  store: RoutingStore,
  departmentId?: string,
  teamId?: string,
): { departmentName?: string; teamName?: string } {
  return {
    departmentName: store.departments.find((d) => d.id === departmentId)?.name,
    teamName: store.teams.find((t) => t.id === teamId)?.name,
  };
}

/** Least-busy online agent matching optional department/team filters. */
export async function pickAutomaticAgent(args: {
  departmentId?: string;
  teamId?: string;
}): Promise<{
  agent: LiveAgent;
  departmentName?: string;
  teamName?: string;
} | null> {
  const store = await ensureRouting();
  const sessions = await listSessions();
  const loadByAgent = new Map<string, number>();
  for (const s of sessions) {
    if (s.status === "with_agent" && s.agentId) {
      loadByAgent.set(s.agentId, (loadByAgent.get(s.agentId) || 0) + 1);
    }
  }

  const maxOpen = normalizeMaxOpenChats(store.settings.maxOpenChatsPerAgent);

  let candidates = store.agents.filter((a) => a.online && !a.deleted);
  if (args.teamId) {
    candidates = candidates.filter((a) => a.teamId === args.teamId);
  } else if (args.departmentId) {
    candidates = candidates.filter((a) => a.departmentId === args.departmentId);
  }
  candidates = candidates.filter((a) => (loadByAgent.get(a.id) || 0) < maxOpen);

  if (!candidates.length) return null;

  candidates.sort((a, b) => {
    const loadA = loadByAgent.get(a.id) || 0;
    const loadB = loadByAgent.get(b.id) || 0;
    if (loadA !== loadB) return loadA - loadB;
    return a.name.localeCompare(b.name, "fa");
  });

  const agent = candidates[0];
  const labels = resolveOrgLabels(store, agent.departmentId, agent.teamId);
  return { agent, ...labels };
}

export function filterQueueForAgent(
  sessions: ChatSession[],
  agent: LiveAgent | null,
  mode: DistributionMode,
): ChatSession[] {
  const queue = sessions.filter(
    (s) => s.status === "waiting_agent" || s.status === "with_agent",
  );
  if (!agent) return queue;

  const normalized = normalizeDistributionMode(mode);

  return queue.filter((s) => {
    if (s.status === "with_agent") {
      return s.agentId === agent.id;
    }
    // waiting — manual_only: supervisors assign; operators do not pick from a shared queue
    if (normalized === "manual_only") {
      return false;
    }
    // least_loaded: waiting items are usually already assigned; show unassigned for fallback claim
    if (normalized === "least_loaded") {
      if (s.agentId) return s.agentId === agent.id;
    }
    if (s.teamId) return s.teamId === agent.teamId;
    if (s.departmentId) return s.departmentId === agent.departmentId;
    return true;
  });
}
