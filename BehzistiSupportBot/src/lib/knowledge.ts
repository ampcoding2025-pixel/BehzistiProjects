import { readdir, readFile } from "fs/promises";
import path from "path";
import {
  loadCuratedFaqItems,
  type FaqLocale,
} from "./curated-faq";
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
  /** Curated FAQ locale — default Persian (`fa` → FAQ/ICF_FAQ_FA.json). */
  locale?: FaqLocale | string;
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
  meta?: Record<string, unknown>;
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
const baseCacheByLocale = new Map<string, { docs: KnowledgeDoc[]; at: number }>();
const CACHE_TTL_MS = Number(process.env.KNOWLEDGE_CACHE_TTL_MS || 60_000) || 60_000;

function normalizeKnowledgeLocale(raw?: string | null): FaqLocale {
  const v = (raw || "fa").trim().toLowerCase();
  return v === "en" || v === "english" ? "en" : "fa";
}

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

async function loadBaseKnowledge(locale: FaqLocale = "fa"): Promise<KnowledgeDoc[]> {
  const now = Date.now();
  const cached = baseCacheByLocale.get(locale);
  if (cached && now - cached.at < CACHE_TTL_MS) return cached.docs;

  const [curatedFaqs, circulars, laws] = await Promise.all([
    loadCuratedFaqItems(locale),
    loadJsonFolder<CircularItem>("circulars"),
    loadJsonFolder<LawItem>("laws"),
  ]);

  // Never load legacy `data/knowledge/faq/*` — FAQ corpus is FAQ/*.json (+ uploads/Didban).
  // Default locale fa → FAQ/ICF_FAQ_FA.json (not EN ICF_FAQ.json).
  const faqs: FaqItem[] = curatedFaqs.map((f) => ({
    id: f.id,
    title: f.title,
    category: f.category,
    tags: f.tags,
    appIds: f.appIds,
    categoryIds: f.categoryIds,
    question: f.question,
    answer: f.answer,
    status: f.status,
    version: f.version,
    owner: f.owner,
    effectiveFrom: f.effectiveFrom,
    effectiveTo: f.effectiveTo,
    meta: f.meta,
  }));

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
      meta: {
        category: item.category ?? "",
        locale,
        corpus: String(item.meta?.corpus ?? ""),
      },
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
  baseCacheByLocale.set(locale, { docs: withOverrides, at: now });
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
  const locale = normalizeKnowledgeLocale(opts?.locale);
  const base = await loadBaseKnowledge(locale);
  const uploads = await loadUploadedDocsForRag(opts?.uploadVisibility ?? null);
  if (!uploads.length) return base;
  return applyLifecycleOverrides([...base, ...uploads]);
}

export function invalidateKnowledgeCache() {
  baseCacheByLocale.clear();
  void import("./embeddings")
    .then((m) => m.invalidateEmbeddingCache())
    .catch(() => undefined);
}
