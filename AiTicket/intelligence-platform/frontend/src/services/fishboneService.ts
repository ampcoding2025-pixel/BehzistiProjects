import type { FishboneDiagramModel, FishboneCategory, FishboneCause } from "@/types/fishbone";

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL?.trim() || "/intelligence-api";

/** Generic labels that should never appear as the list title — extract the real entity instead. */
const GENERIC_CAUSE_TITLES = new Set([
  "گلوگاه مرحله گردش",
  "تمرکز جغرافیایی",
  "تأخیر متمرکز روی فرد",
  "شکاف پاسخ موضوعی",
  "نویز ورودی صوتی",
  "نقطه تغییر زمانی",
]);

/** These describe the KPI problem/effect — not a root cause. Drop from fishbone bones. */
const EFFECT_AS_CAUSE = new Set([
  "فاصله از هدف رسمی",
  "h-target-gap",
]);

function isEffectAsCause(input: { id?: string | null; title?: string | null; text?: string | null }): boolean {
  const id = (input.id || "").trim();
  const title = (input.title || input.text || "").trim();
  if (EFFECT_AS_CAUSE.has(id) || EFFECT_AS_CAUSE.has(title)) return true;
  if (title.includes("فاصله از هدف")) return true;
  return false;
}

function firstQuoted(text?: string | null): string | null {
  const m = (text || "").match(/«([^»]+)»/);
  return m?.[1]?.trim() || null;
}

/** Prefer concrete stage/person/region/subject names over abstract category jargon. */
export function concreteCauseText(input: {
  title?: string | null;
  statement?: string | null;
  departmentName?: string | null;
}): string {
  const dept = (input.departmentName || "").trim();
  if (dept) return dept;

  const title = (input.title || "").trim();
  const fromTitle = firstQuoted(title);
  if (fromTitle) return fromTitle;

  const fromStatement = firstQuoted(input.statement);
  if (title && !GENERIC_CAUSE_TITLES.has(title) && !title.startsWith("ناهنجاری:")) {
    return title;
  }
  if (fromStatement) return fromStatement;
  if (title && !GENERIC_CAUSE_TITLES.has(title)) return title;
  return fromStatement || title || "علت بدون عنوان";
}

export function normalizeFishboneModel(model: FishboneDiagramModel): FishboneDiagramModel {
  return {
    ...model,
    categories: (model.categories || [])
      .map((cat) => ({
        ...cat,
        description: undefined,
        causes: (cat.causes || [])
          .filter((cause) => !isEffectAsCause({ id: cause.id, title: cause.text, text: cause.text }))
          .map((cause) => ({
            ...cause,
            text: concreteCauseText({
              title: cause.text,
              statement: cause.evidence,
              departmentName: cause.departmentName,
            }),
          })),
      }))
      .filter((cat) => cat.causes.length > 0),
  };
}

/** Seed fishbone ONLY from agent-discovered categories — no fixed template. */
export function seedFishboneFromInvestigation(input: {
  investigationId?: string | null;
  kpiId?: string | null;
  problem?: string;
  agentFishbone?: {
    effect?: { label?: string; detail?: string };
    categories?: {
      id: string;
      label: string;
      description?: string;
      causes?: {
        id: string;
        title: string;
        statement: string;
        strength?: string;
        status?: string;
        evidenceRefs?: string[];
        requiredForValidation?: string[];
        departmentId?: number | null;
        departmentName?: string | null;
      }[];
    }[];
    epistemicNote?: string;
  } | null;
  evidenceHints?: { id: string; claim: string; support?: string }[];
}): FishboneDiagramModel {
  const cats: FishboneCategory[] = [];

  for (const ac of input.agentFishbone?.categories ?? []) {
    const causes: FishboneCause[] = [];
    for (const cause of ac.causes ?? []) {
      if (isEffectAsCause({ id: cause.id, title: cause.title })) continue;
      const linkedEvidence = (input.evidenceHints ?? [])
        .filter((e) => (cause.evidenceRefs ?? []).some((r) => e.id.includes(r) || r.includes(e.id)))
        .slice(0, 4);
      const text = concreteCauseText({
        title: cause.title,
        statement: cause.statement,
        departmentName: cause.departmentName,
      });
      causes.push({
        id: cause.id || crypto.randomUUID(),
        text,
        status: "hypothesis",
        evidence: cause.statement,
        strength: (cause.strength as FishboneCause["strength"]) || "medium",
        sourceAgent: "root_cause",
        linkedFindingIds: cause.evidenceRefs,
        departmentId: cause.departmentId ?? null,
        departmentName: cause.departmentName || text || null,
        evidenceItems: linkedEvidence.map((e) => ({
          id: e.id,
          kind: "observation" as const,
          claim: e.claim,
          support: e.support,
          sourceRef: e.id,
        })),
      });
    }
    if (!causes.length) continue;
    cats.push({
      id: ac.id || crypto.randomUUID(),
      name: ac.label || ac.id,
      causes,
    });
  }

  const problem =
    input.problem ||
    input.agentFishbone?.effect?.detail ||
    input.agentFishbone?.effect?.label ||
    "انحراف شاخص";

  return normalizeFishboneModel({
    investigationId: input.investigationId,
    kpiId: input.kpiId,
    problem,
    categories: cats,
  });
}

export async function saveFishboneDiagram(model: FishboneDiagramModel): Promise<FishboneDiagramModel> {
  const res = await fetch(`${API_BASE}/v1/fishbone`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      investigationId: model.investigationId,
      kpiId: model.kpiId,
      problem: model.problem,
      categories: model.categories,
      epistemicNote: model.epistemicNote,
    }),
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export async function loadFishboneDiagram(investigationId: string): Promise<FishboneDiagramModel | null> {
  const res = await fetch(`${API_BASE}/v1/fishbone?investigationId=${encodeURIComponent(investigationId)}`, {
    cache: "no-store",
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(await res.text());
  const data = await res.json();
  return data?.diagram ?? data ?? null;
}
