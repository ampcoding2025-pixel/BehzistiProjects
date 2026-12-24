import { mkdir, readFile, stat } from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";
import { AsyncLocalStorage } from "async_hooks";
import { writeFileAtomic } from "./persist/atomic";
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
import { isPlatformAdminKey } from "./platform-admin";
import { listSessions } from "./store";
import {
  BEHZISTI_ORG_DEPT_ID,
  buildBehzistiOrgDepartment,
} from "./behzisti-org";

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
    access: normalizeAccess(agent.access, role),
  };
}

const RUNTIME = path.join(process.cwd(), "data", "runtime");
const ROUTING_FILE = path.join(RUNTIME, "routing.json");

const routingLock = new AsyncLocalStorage<boolean>();
let routingChain: Promise<void> = Promise.resolve();

/** Serialize routing reads/writes so a stale snapshot cannot wipe a newer grant. */
export async function withRoutingLock<T>(fn: () => Promise<T>): Promise<T> {
  if (routingLock.getStore()) return fn();
  let release!: () => void;
  const previous = routingChain;
  routingChain = new Promise<void>((resolve) => {
    release = resolve;
  });
  await previous;
  try {
    return await routingLock.run(true, fn);
  } finally {
    release();
  }
}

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
    buildBehzistiOrgDepartment(),
    {
      id: "dept-it",
      name: "پشتیبانی سامانه‌ها",
      description: "مشکلات فنی، ورود، دسترسی و سامانه‌های سازمانی",
      memberIds: ["agent-sara", "agent-reza", "agent-hossein", "2360141422"],
    },
    {
      id: "dept-social",
      name: "امور مددجویی",
      description: "خدمات مددکاری، مستمری و پرونده‌های اجتماعی",
      memberIds: ["agent-neda", "agent-amir"],
    },
    {
      id: "dept-legal",
      name: "حقوقی و بخشنامه‌ها",
      description: "قوانین، ضوابط و بخشنامه‌های سازمانی",
      memberIds: ["2360141422", "agent-leila", "agent-parinaz", "agent-omid"],
      orgTree: [
        {
          id: "legal-root",
          parentId: null,
          name: "مدیریت حقوقی",
          title: "مدیر",
          memberIds: ["2360141422"],
          sortOrder: 0,
        },
        {
          id: "legal-circular-unit",
          parentId: "legal-root",
          name: "واحد بخشنامه‌ها",
          title: "سرپرست",
          memberIds: ["agent-leila"],
          sortOrder: 0,
        },
        {
          id: "legal-circular-staff",
          parentId: "legal-circular-unit",
          name: "کارشناسان بخشنامه",
          title: "کارشناس",
          memberIds: ["agent-parinaz"],
          sortOrder: 0,
        },
        {
          id: "legal-law-unit",
          parentId: "legal-root",
          name: "واحد قوانین و ضوابط",
          title: "سرپرست",
          memberIds: ["agent-omid"],
          sortOrder: 1,
        },
      ],
    },
  ],
  teams: [
    {
      id: "team-it-l1",
      departmentId: "dept-it",
      name: "سطح یک سامانه‌ها",
      adminIds: ["agent-sara"],
      memberIds: ["agent-sara", "agent-hossein", "2360141422"],
      linkedDepartmentIds: ["dept-legal"],
    },
    { id: "team-it-l2", departmentId: "dept-it", name: "سطح دو تخصصی", adminIds: ["agent-reza"], memberIds: ["agent-reza"] },
    {
      id: "team-social-pension",
      departmentId: "dept-social",
      name: "مستمری و کمک‌هزینه",
      adminIds: ["agent-neda"],
      memberIds: ["agent-neda"],
    },
    {
      id: "team-social-case",
      departmentId: "dept-social",
      name: "پرونده‌های مددکاری",
      adminIds: ["agent-amir"],
      memberIds: ["agent-amir"],
    },
    {
      id: "team-legal-circular",
      departmentId: "dept-legal",
      name: "بخشنامه‌ها",
      adminIds: ["2360141422", "agent-leila"],
      memberIds: ["2360141422", "agent-leila", "agent-parinaz"],
    },
    {
      id: "team-legal-law",
      departmentId: "dept-legal",
      name: "قوانین و ضوابط",
      adminIds: ["agent-omid"],
      memberIds: ["agent-omid", "2360141422", "agent-leila"],
    },
    {
      id: "team-cross-governance",
      departmentId: "dept-legal",
      name: "حاکمیت دانش بین‌اداره‌ای",
      description: "اشتراک اسناد بین حقوقی و پشتیبانی سامانه‌ها",
      adminIds: ["2360141422"],
      memberIds: [
        "2360141422",
        "agent-leila",
        "agent-parinaz",
        "agent-sara",
        "agent-hossein",
      ],
      linkedDepartmentIds: ["dept-it"],
    },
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
      role: "supervisor",
    }),
    withRole({
      id: "2360141422",
      name: "مریم علی پور",
      departmentId: "dept-legal",
      teamId: "team-legal-circular",
      email: "marialipoor2025@gmail.com",
      online: true,
      role: "admin",
    }),
    withRole({
      id: "agent-parinaz",
      name: "پریناز کاظمی",
      departmentId: "dept-legal",
      teamId: "team-legal-circular",
      email: "parinaz.kazemi@behzisti.local",
      online: true,
      role: "agent",
    }),
    withRole({
      id: "agent-hossein",
      name: "حسین مرادی",
      departmentId: "dept-it",
      teamId: "team-it-l1",
      email: "hossein.moradi@behzisti.local",
      online: true,
      role: "agent",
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
  "2360141422": "marialipoor2025@gmail.com",
  "agent-parinaz": "parinaz.kazemi@behzisti.local",
  "agent-hossein": "hossein.moradi@behzisti.local",
};

function mergeSeedAgents(agents: LiveAgent[]): LiveAgent[] {
  const byId = new Map(agents.map((a) => [a.id, a]));
  for (const seed of DEFAULT_STORE.agents) {
    const existing = byId.get(seed.id);
    if (!existing) {
      byId.set(seed.id, seed);
      continue;
    }
    // Keep sole platform admin (2360141422) elevated.
    if (seed.id === "2360141422" && seed.role === "admin" && existing.role !== "admin") {
      byId.set(seed.id, {
        ...existing,
        role: "admin",
        access: accessForRole("admin"),
        email: existing.email || seed.email,
        name: existing.name || seed.name,
      });
    }
  }
  // Enforce: only 2360141422 may remain admin.
  return Array.from(byId.values()).map((a) => {
    if (a.role !== "admin") return a;
    if (isPlatformAdminKey(a.id)) return a;
    return { ...a, role: "agent" as const, access: accessForRole("agent") };
  });
}

function mergeSeedTeams(teams: Team[]): Team[] {
  const byId = new Map(teams.map((t) => [t.id, t]));
  for (const seed of DEFAULT_STORE.teams) {
    const existing = byId.get(seed.id);
    if (!existing) {
      byId.set(seed.id, seed);
      continue;
    }
    byId.set(seed.id, {
      ...seed,
      ...existing,
      adminIds: existing.adminIds?.length ? existing.adminIds : seed.adminIds,
      memberIds: existing.memberIds?.length ? existing.memberIds : seed.memberIds,
      linkedDepartmentIds: existing.linkedDepartmentIds?.length
        ? existing.linkedDepartmentIds
        : seed.linkedDepartmentIds,
    });
  }
  return Array.from(byId.values());
}

function mergeSeedDepartments(departments: Department[]): Department[] {
  const byId = new Map(departments.map((d) => [d.id, d]));
  for (const seed of DEFAULT_STORE.departments) {
    const existing = byId.get(seed.id);
    if (!existing) {
      byId.set(seed.id, seed);
      continue;
    }
    byId.set(seed.id, {
      ...seed,
      ...existing,
      memberIds: existing.memberIds?.length ? existing.memberIds : seed.memberIds,
      orgTree: existing.orgTree?.length ? existing.orgTree : seed.orgTree,
    });
  }
  // Always sync official Behzisti org hierarchy (preserve per-node memberIds)
  const existingOrg = byId.get(BEHZISTI_ORG_DEPT_ID) || null;
  byId.set(BEHZISTI_ORG_DEPT_ID, buildBehzistiOrgDepartment(existingOrg));
  return Array.from(byId.values());
}

function normalizeStore(parsed: Partial<RoutingStore>): RoutingStore {
  const departments = mergeSeedDepartments(
    parsed.departments?.length ? parsed.departments : DEFAULT_STORE.departments,
  );
  const teams = mergeSeedTeams(
    parsed.teams?.length ? parsed.teams : DEFAULT_STORE.teams,
  );
  const agentsSource = mergeSeedAgents(
    parsed.agents?.length ? parsed.agents : DEFAULT_STORE.agents,
  );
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

async function routingFileExists(): Promise<boolean> {
  try {
    await stat(ROUTING_FILE);
    return true;
  } catch {
    return false;
  }
}

async function ensureRouting(): Promise<RoutingStore> {
  if (!routingLock.getStore()) {
    return withRoutingLock(() => loadRoutingUnlocked());
  }
  return loadRoutingUnlocked();
}

async function loadRoutingUnlocked(): Promise<RoutingStore> {
  await mkdir(RUNTIME, { recursive: true });
  const exists = await routingFileExists();
  if (!exists) {
    const seed = structuredClone(DEFAULT_STORE);
    await saveRouting(seed);
    return seed;
  }

  let raw = "";
  let lastError: unknown;
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      raw = await readFile(ROUTING_FILE, "utf8");
      const parsed = JSON.parse(raw) as Partial<RoutingStore>;
      const normalized = normalizeStore(parsed);
      const next = JSON.stringify(normalized, null, 2);
      // Rewrite only when migration actually changed the store. Writing on every
      // read raced with role grants and dropped newly approved agents.
      if (next !== raw.trimEnd()) {
        await saveRouting(normalized);
      }
      return normalized;
    } catch (err) {
      lastError = err;
      await new Promise((resolve) => setTimeout(resolve, 20 * (attempt + 1)));
    }
  }

  console.error("[routing] failed to read routing.json; refusing to reset store", lastError);
  throw lastError instanceof Error ? lastError : new Error("ROUTING_READ_FAILED");
}

async function saveRouting(store: RoutingStore) {
  if (!routingLock.getStore()) {
    throw new Error("ROUTING_LOCK_REQUIRED");
  }
  await writeFileAtomic(ROUTING_FILE, JSON.stringify(store, null, 2));
}

export async function getRoutingStore(): Promise<RoutingStore> {
  return ensureRouting();
}

/**
 * Return a team that belongs to the department, creating a default team when
 * the department has none (for example the organization department).
 */
export async function ensureTeamForDepartment(
  departmentId: string,
): Promise<{ store: RoutingStore; team: Team; departmentId: string }> {
  return withRoutingLock(async () => {
    const store = await loadRoutingUnlocked();
    const department =
      store.departments.find((d) => d.id === departmentId) || store.departments[0];
    if (!department) throw new Error("DEPARTMENT_NOT_FOUND");
    let team = store.teams.find((t) => t.departmentId === department.id);
    if (!team) {
      team = {
        id: randomUUID(),
        departmentId: department.id,
        name: "تیم پیش‌فرض",
        adminIds: [],
        memberIds: [],
      };
      store.teams.push(team);
      await saveRouting(store);
    }
    return { store, team, departmentId: department.id };
  });
}

export async function getDistributionMode(): Promise<DistributionMode> {
  const store = await getRoutingStore();
  return store.settings.distributionMode;
}

export async function setDistributionMode(mode: DistributionMode): Promise<RoutingStore> {
  return withRoutingLock(async () => {
  const store = await ensureRouting();
  store.settings.distributionMode = normalizeDistributionMode(mode);
  await saveRouting(store);
  return store;
  });
}

export async function setMaxOpenChatsPerAgent(max: number): Promise<RoutingStore> {
  return withRoutingLock(async () => {
  const store = await ensureRouting();
  store.settings.maxOpenChatsPerAgent = normalizeMaxOpenChats(max);
  await saveRouting(store);
  return store;
  });
}

export async function setBusinessHours(hours: BusinessHours): Promise<RoutingStore> {
  return withRoutingLock(async () => {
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
  });
}

export async function upsertDepartment(
  input: Partial<Department> & { name: string },
): Promise<RoutingStore> {
  return withRoutingLock(async () => {
  const store = await ensureRouting();
  const memberIds = Array.isArray(input.memberIds)
    ? [...new Set(input.memberIds.filter(Boolean))]
    : undefined;
  const aiEnabled =
    typeof input.aiEnabled === "boolean" ? input.aiEnabled : undefined;
  const orgTree = Array.isArray(input.orgTree) ? input.orgTree : undefined;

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
        orgTree: orgTree ?? store.departments[idx].orgTree ?? [],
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
      orgTree: orgTree ?? [],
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
  });
}

/**
 * Assign a user (SSO/agent key) to one org-tree level in a department.
 * Removes them from other nodes in that department first.
 * Pass orgNodeId=null to clear their level in that department.
 */
export async function assignUserToOrgLevel(input: {
  userKey: string;
  departmentId: string;
  orgNodeId: string | null;
}): Promise<RoutingStore> {
  return withRoutingLock(async () => {
  const store = await ensureRouting();
  const idx = store.departments.findIndex((d) => d.id === input.departmentId);
  if (idx < 0) throw new Error("DEPARTMENT_NOT_FOUND");
  const key = String(input.userKey || "").trim();
  if (!key) throw new Error("USER_KEY_REQUIRED");

  const dept = store.departments[idx];
  const tree = [...(dept.orgTree || [])];
  if (input.orgNodeId && !tree.some((n) => n.id === input.orgNodeId)) {
    throw new Error("ORG_NODE_NOT_FOUND");
  }

  const nextTree = tree.map((n) => {
    const members = (n.memberIds || []).filter(
      (m) => m.toLowerCase() !== key.toLowerCase(),
    );
    if (input.orgNodeId && n.id === input.orgNodeId) {
      members.push(key);
    }
    return { ...n, memberIds: [...new Set(members)] };
  });

  const deptMembers = (dept.memberIds || []).filter(
    (m) => m.toLowerCase() !== key.toLowerCase(),
  );
  if (input.orgNodeId) deptMembers.push(key);

  store.departments[idx] = {
    ...dept,
    orgTree: nextTree,
    memberIds: [...new Set(deptMembers)],
  };
  await saveRouting(store);
  return store;
  });
}

export async function setDepartmentOrgTree(
  departmentId: string,
  orgTree: Department["orgTree"],
): Promise<RoutingStore> {
  return withRoutingLock(async () => {
  const store = await ensureRouting();
  const idx = store.departments.findIndex((d) => d.id === departmentId);
  if (idx < 0) throw new Error("DEPARTMENT_NOT_FOUND");
  const cleaned = (orgTree || [])
    .filter((n) => n && String(n.name || "").trim() && String(n.id || "").trim())
    .map((n, i) => ({
      id: String(n.id).trim(),
      parentId: n.parentId ? String(n.parentId).trim() : null,
      name: String(n.name).trim(),
      title: n.title?.trim() || undefined,
      kind: n.kind?.trim() || undefined,
      memberIds: Array.isArray(n.memberIds)
        ? [...new Set(n.memberIds.filter(Boolean))]
        : [],
      sortOrder: typeof n.sortOrder === "number" ? n.sortOrder : i,
    }));
  // Drop parent links that point outside the tree
  const ids = new Set(cleaned.map((n) => n.id));
  for (const n of cleaned) {
    if (n.parentId && !ids.has(n.parentId)) n.parentId = null;
    if (n.parentId === n.id) n.parentId = null;
  }
  store.departments[idx] = {
    ...store.departments[idx],
    orgTree: cleaned,
  };
  await saveRouting(store);
  return store;
  });
}

export async function upsertTeam(
  input: Partial<Team> & { name: string; departmentId: string },
): Promise<RoutingStore> {
  return withRoutingLock(async () => {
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
        adminIds: input.adminIds ?? store.teams[idx].adminIds,
        memberIds: input.memberIds ?? store.teams[idx].memberIds,
        linkedDepartmentIds:
          input.linkedDepartmentIds ?? store.teams[idx].linkedDepartmentIds,
      };
    }
  } else {
    store.teams.push({
      id: randomUUID(),
      departmentId: input.departmentId,
      name: input.name.trim(),
      description: input.description?.trim(),
      adminIds: input.adminIds || [],
      memberIds: input.memberIds || [],
      linkedDepartmentIds: input.linkedDepartmentIds || [],
    });
  }
  await saveRouting(store);
  return store;
  });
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
  return withRoutingLock(async () => {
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
          ? normalizeAccess(input.access, role)
          : input.role
            ? accessForRole(role)
            : normalizeAccess(store.agents[idx].access, role);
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
    } else {
      const role = normalizeRole(input.role);
      store.agents.push(
        withRole({
          id: input.id,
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
  });
}

export async function setAgentDeleted(agentId: string, deleted: boolean): Promise<RoutingStore> {
  return withRoutingLock(async () => {
  const store = await ensureRouting();
  const agent = store.agents.find((a) => a.id === agentId);
  if (!agent) throw new Error("AGENT_NOT_FOUND");
  agent.deleted = deleted;
  if (deleted) agent.online = false;
  await saveRouting(store);
  return store;
  });
}

export async function setAgentOnline(agentId: string, online: boolean): Promise<RoutingStore> {
  return withRoutingLock(async () => {
  const store = await ensureRouting();
  const agent = store.agents.find((a) => a.id === agentId);
  if (!agent) throw new Error("AGENT_NOT_FOUND");
  agent.online = online;
  await saveRouting(store);
  return store;
  });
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
  const store = await getRoutingStore();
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
