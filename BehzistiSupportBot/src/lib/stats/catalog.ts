import { listSessions } from "@/lib/store";
import { listAuditEvents } from "@/lib/audit/log";
import { loadKnowledge } from "@/lib/knowledge";

export type StatDefinition = {
  id: string;
  title: string;
  titleFa: string;
  description: string;
  unit: string;
  risk: "read";
};

export const STAT_CATALOG: StatDefinition[] = [
  {
    id: "sessions.active",
    title: "Active chat sessions",
    titleFa: "جلسات گفتگوی فعال",
    description: "Sessions in bot, waiting_agent, or with_agent status",
    unit: "count",
    risk: "read",
  },
  {
    id: "sessions.by_status",
    title: "Sessions by status",
    titleFa: "جلسات بر اساس وضعیت",
    description: "Breakdown of all sessions by status",
    unit: "map",
    risk: "read",
  },
  {
    id: "handoff.waiting",
    title: "Waiting handoff queue",
    titleFa: "صف انتظار کارشناس",
    description: "Sessions waiting for a live agent",
    unit: "count",
    risk: "read",
  },
  {
    id: "knowledge.published",
    title: "Published knowledge docs",
    titleFa: "اسناد دانش منتشرشده",
    description: "Retrievable published documents in corpus",
    unit: "count",
    risk: "read",
  },
  {
    id: "audit.last_24h",
    title: "Audit events (24h)",
    titleFa: "رویدادهای ممیزی ۲۴ ساعت",
    description: "Audit rows in the last 24 hours",
    unit: "count",
    risk: "read",
  },
];

export type StatResult = {
  id: string;
  value: number | Record<string, number>;
  unit: string;
  computedAt: string;
  provenance: string;
};

export async function computeStat(id: string): Promise<StatResult> {
  const computedAt = new Date().toISOString();
  const def = STAT_CATALOG.find((s) => s.id === id);
  if (!def) throw new Error("STAT_NOT_IN_CATALOG");

  if (id === "sessions.active") {
    const sessions = await listSessions();
    const value = sessions.filter((s) =>
      ["bot", "waiting_agent", "with_agent"].includes(s.status),
    ).length;
    return {
      id,
      value,
      unit: def.unit,
      computedAt,
      provenance: "listSessions().filter(status in active)",
    };
  }

  if (id === "sessions.by_status") {
    const sessions = await listSessions();
    const value: Record<string, number> = {};
    for (const s of sessions) {
      value[s.status] = (value[s.status] || 0) + 1;
    }
    return {
      id,
      value,
      unit: def.unit,
      computedAt,
      provenance: "listSessions() group by status",
    };
  }

  if (id === "handoff.waiting") {
    const sessions = await listSessions();
    const value = sessions.filter((s) => s.status === "waiting_agent").length;
    return {
      id,
      value,
      unit: def.unit,
      computedAt,
      provenance: "listSessions().filter(waiting_agent)",
    };
  }

  if (id === "knowledge.published") {
    const docs = await loadKnowledge();
    const value = docs.filter((d) => d.governance.status === "published").length;
    return {
      id,
      value,
      unit: def.unit,
      computedAt,
      provenance: "loadKnowledge().filter(published)",
    };
  }

  if (id === "audit.last_24h") {
    const events = await listAuditEvents(500);
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    const value = events.filter((e) => Date.parse(e.at) >= cutoff).length;
    return {
      id,
      value,
      unit: def.unit,
      computedAt,
      provenance: "listAuditEvents(500) where at >= now-24h",
    };
  }

  throw new Error("STAT_NOT_IMPLEMENTED");
}
