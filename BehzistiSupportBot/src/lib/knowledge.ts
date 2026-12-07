import { readdir, readFile } from "fs/promises";
import path from "path";
import { loadEnabledDatabaseDocs } from "./didban-sources";
import {
  applyLifecycleOverrides,
  defaultGovernance,
} from "./knowledge-lifecycle";
import {
  loadUploadedDocsForRag,
  type UploadVisibilityPrincipal,
} from "./knowledge-uploads";
import type { KnowledgeDoc, KnowledgeLifecycleStatus } from "./types";

const ROOT = path.join(process.cwd(), "data", "knowledge");

export type LoadKnowledgeOptions = {
  /** When set, uploads are filtered by share/hierarchy ACL. Absent → no uploads in corpus. */
  uploadVisibility?: UploadVisibilityPrincipal | null;
};

type FaqItem = {
  id: string;
  title: string;
  category?: string;
  tags?: string[];
  appIds?: string[];
  categoryIds?: string[];
  question: string;
  answer: string;
  status?: KnowledgeLifecycleStatus;
  version?: string;
  owner?: string;
  effectiveFrom?: string;
  effectiveTo?: string;
};

type CircularItem = {
  id: string;
  title: string;
  number?: string;
  date?: string;
  issuer?: string;
  tags?: string[];
  appIds?: string[];
  categoryIds?: string[];
  summary: string;
  body: string;
  status?: KnowledgeLifecycleStatus;
  version?: string;
  owner?: string;
  effectiveFrom?: string;
  effectiveTo?: string;
};

type LawItem = {
  id: string;
  title: string;
  source?: string;
  tags?: string[];
  appIds?: string[];
  categoryIds?: string[];
  summary: string;
  body: string;
  status?: KnowledgeLifecycleStatus;
  version?: string;
  owner?: string;
  documentNumber?: string;
  effectiveFrom?: string;
  effectiveTo?: string;
};

/** Base corpus only (faq / circular / law / DB) — never include ACL-scoped uploads. */
let baseCache: KnowledgeDoc[] | null = null;
let baseCacheAt = 0;
const CACHE_TTL_MS = Number(process.env.KNOWLEDGE_CACHE_TTL_MS || 60_000) || 60_000;

async function readJson<T>(filePath: string): Promise<T> {
  const raw = await readFile(filePath, "utf8");
  return JSON.parse(raw) as T;
}

async function loadJsonFolder<T>(folder: string): Promise<T[]> {
  const dir = path.join(ROOT, folder);
  const files = (await readdir(dir)).filter((f) => f.endsWith(".json"));
  const chunks = await Promise.all(files.map((f) => readJson<T[]>(path.join(dir, f))));
  return chunks.flat();
}

async function loadBaseKnowledge(): Promise<KnowledgeDoc[]> {
  const now = Date.now();
  if (baseCache && now - baseCacheAt < CACHE_TTL_MS) return baseCache;

  const [faqs, circulars, laws] = await Promise.all([
    loadJsonFolder<FaqItem>("faq"),
    loadJsonFolder<CircularItem>("circulars"),
    loadJsonFolder<LawItem>("laws"),
  ]);

  const docs: KnowledgeDoc[] = [
    ...faqs.map((item) => ({
      id: item.id,
      source: "faq" as const,
      title: item.title,
      text: `${item.question}\n${item.answer}`,
      tags: item.tags ?? [],
      appIds: item.appIds ?? ["*"],
      categoryIds: item.categoryIds,
      governance: defaultGovernance({
        status: item.status || "published",
        version: item.version || "1",
        owner: item.owner,
        categoryIds: item.categoryIds,
        effectiveFrom: item.effectiveFrom,
        effectiveTo: item.effectiveTo,
        validity: "authoritative",
      }),
      meta: { category: item.category ?? "" },
    })),
    ...circulars.map((item) => ({
      id: item.id,
      source: "circular" as const,
      title: item.title,
      text: `${item.summary}\n${item.body}`,
      tags: item.tags ?? [],
      appIds: item.appIds ?? ["*"],
      categoryIds: item.categoryIds,
      governance: defaultGovernance({
        status: item.status || "published",
        version: item.version || "1",
        number: item.number,
        issuer: item.issuer || "سازمان بهزیستی کشور",
        owner: item.owner,
        categoryIds: item.categoryIds,
        effectiveFrom: item.effectiveFrom || item.date,
        effectiveTo: item.effectiveTo,
        date: item.date,
        validity: "authoritative",
      }),
      meta: {
        number: item.number ?? "",
        date: item.date ?? "",
      },
    })),
    ...laws.map((item) => ({
      id: item.id,
      source: "law" as const,
      title: item.title,
      text: `${item.summary}\n${item.body}`,
      tags: item.tags ?? [],
      appIds: item.appIds ?? ["*"],
      categoryIds: item.categoryIds,
      governance: defaultGovernance({
        status: item.status || "published",
        version: item.version || "1",
        documentNumber: item.documentNumber,
        issuer: item.source,
        sourceLabel: item.source,
        owner: item.owner,
        categoryIds: item.categoryIds,
        effectiveFrom: item.effectiveFrom,
        effectiveTo: item.effectiveTo,
        validity: "authoritative",
      }),
      meta: { source: item.source ?? "" },
    })),
    ...(await loadEnabledDatabaseDocs()),
  ];

  const withOverrides = await applyLifecycleOverrides(docs);
  baseCache = withOverrides;
  baseCacheAt = now;
  return withOverrides;
}

/**
 * Organizational knowledge + ACL-filtered uploads.
 * Pass `uploadVisibility` from SSO for chat/RAG; omit for admin inventory
 * (uploads excluded unless principal provided — use loadUploadedDocs separately).
 */
export async function loadKnowledge(
  opts?: LoadKnowledgeOptions,
): Promise<KnowledgeDoc[]> {
  const base = await loadBaseKnowledge();
  const uploads = await loadUploadedDocsForRag(opts?.uploadVisibility ?? null);
  if (!uploads.length) return base;
  return applyLifecycleOverrides([...base, ...uploads]);
}

export function invalidateKnowledgeCache() {
  baseCache = null;
  baseCacheAt = 0;
  void import("./embeddings")
    .then((m) => m.invalidateEmbeddingCache())
    .catch(() => undefined);
}
