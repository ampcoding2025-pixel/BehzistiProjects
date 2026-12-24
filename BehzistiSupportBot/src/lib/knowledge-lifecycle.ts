import { mkdir, readFile } from "fs/promises";
import path from "path";
import { writeJsonAtomic, runtimeDir } from "@/lib/persist/atomic";
import type {
  AnswerCitation,
  KnowledgeDoc,
  KnowledgeGovernance,
  KnowledgeLifecycleStatus,
  RetrievedChunk,
} from "./types";

export type LifecycleOverride = {
  status: KnowledgeLifecycleStatus;
  revokedAt?: string;
  publishedAt?: string;
  version?: string;
  note?: string;
  updatedAt: string;
};

type OverrideStore = { overrides: Record<string, LifecycleOverride> };

const OVERRIDE_FILE = path.join(runtimeDir(), "knowledge-lifecycle.json");

const RETRIEVABLE: KnowledgeLifecycleStatus[] = ["published"];

async function loadOverrides(): Promise<OverrideStore> {
  await mkdir(runtimeDir(), { recursive: true });
  try {
    const raw = await readFile(OVERRIDE_FILE, "utf8");
    const parsed = JSON.parse(raw) as OverrideStore;
    return { overrides: parsed.overrides || {} };
  } catch {
    return { overrides: {} };
  }
}

async function saveOverrides(store: OverrideStore): Promise<void> {
  await writeJsonAtomic(OVERRIDE_FILE, store);
}

export function defaultGovernance(
  partial?: Partial<KnowledgeGovernance> & { date?: string; number?: string; sourceLabel?: string },
): KnowledgeGovernance {
  return {
    status: partial?.status || "published",
    version: partial?.version || "1",
    documentNumber: partial?.documentNumber || partial?.number,
    issuer: partial?.issuer || partial?.sourceLabel,
    effectiveFrom: partial?.effectiveFrom || partial?.date,
    effectiveTo: partial?.effectiveTo,
    categoryIds: partial?.categoryIds,
    owner: partial?.owner,
    reviewedAt: partial?.reviewedAt,
    publishedAt: partial?.publishedAt,
    revokedAt: partial?.revokedAt,
    validity: partial?.validity || "authoritative",
  };
}

export async function applyLifecycleOverrides(docs: KnowledgeDoc[]): Promise<KnowledgeDoc[]> {
  const { overrides } = await loadOverrides();
  if (!Object.keys(overrides).length) return docs;
  return docs.map((doc) => {
    const o = overrides[doc.id];
    if (!o) return doc;
    return {
      ...doc,
      governance: {
        ...doc.governance,
        status: o.status,
        version: o.version || doc.governance.version,
        publishedAt: o.publishedAt || doc.governance.publishedAt,
        revokedAt: o.revokedAt || doc.governance.revokedAt,
      },
      meta: {
        ...doc.meta,
        lifecycleOverride: o.status,
        lifecycleUpdatedAt: o.updatedAt,
      },
    };
  });
}

export function isCurrentlyEffective(gov: KnowledgeGovernance, now = new Date()): boolean {
  if (gov.effectiveFrom) {
    const from = Date.parse(gov.effectiveFrom);
    if (!Number.isNaN(from) && now.getTime() < from) return false;
  }
  if (gov.effectiveTo) {
    const to = Date.parse(gov.effectiveTo);
    if (!Number.isNaN(to) && now.getTime() > to) return false;
  }
  return true;
}

export function isRetrievableForAnswers(doc: KnowledgeDoc, now = new Date()): boolean {
  if (!RETRIEVABLE.includes(doc.governance.status)) return false;
  if (doc.governance.validity === "available_unvalidated") {
    // Historical Didban: allow only with low trust (caller may down-rank / handoff)
    return true;
  }
  return isCurrentlyEffective(doc.governance, now);
}

export function matchesCategories(
  doc: KnowledgeDoc,
  allowedCategoryIds?: string[] | null,
): boolean {
  // undefined/null = unrestricted; [] = deny-all (Phase 2 default-deny ACL)
  if (allowedCategoryIds == null) return true;
  if (allowedCategoryIds.includes("*")) return true;
  if (!allowedCategoryIds.length) return false;
  const docCats = doc.categoryIds?.length
    ? doc.categoryIds
    : doc.governance.categoryIds || [];
  // Under an ACL allowlist, uncategorized docs are not visible
  if (!docCats.length) return false;
  return docCats.some((c) => allowedCategoryIds.includes(c));
}

export function toCitation(chunk: RetrievedChunk): AnswerCitation {
  const g = chunk.doc.governance;
  const passage = (chunk.chunkText || chunk.doc.text || "").replace(/\s+/g, " ").trim();
  const excerpt = passage.slice(0, 180);
  return {
    id: chunk.doc.id,
    title: chunk.doc.title,
    source: chunk.doc.source,
    score: Number(chunk.score.toFixed(3)),
    documentNumber: g.documentNumber || chunk.doc.meta?.number,
    issuer: g.issuer || chunk.doc.meta?.source,
    version: g.version,
    date: g.effectiveFrom || chunk.doc.meta?.date,
    status: g.status,
    validity: g.validity,
    excerpt: excerpt || undefined,
  };
}

export async function setLifecycleStatus(
  docId: string,
  status: KnowledgeLifecycleStatus,
  opts?: { version?: string; note?: string },
): Promise<LifecycleOverride> {
  const store = await loadOverrides();
  const now = new Date().toISOString();
  const prev = store.overrides[docId];
  const next: LifecycleOverride = {
    status,
    version: opts?.version || prev?.version,
    note: opts?.note,
    updatedAt: now,
    publishedAt: status === "published" ? now : prev?.publishedAt,
    revokedAt: status === "revoked" || status === "deprecated" ? now : prev?.revokedAt,
  };
  store.overrides[docId] = next;
  await saveOverrides(store);
  const { invalidateKnowledgeCache } = await import("./knowledge");
  invalidateKnowledgeCache();
  return next;
}

export async function listLifecycleOverrides(): Promise<Record<string, LifecycleOverride>> {
  return (await loadOverrides()).overrides;
}
