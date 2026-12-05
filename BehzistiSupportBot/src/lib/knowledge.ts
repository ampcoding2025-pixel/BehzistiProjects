import { readdir, readFile } from "fs/promises";
import path from "path";
import { loadEnabledDatabaseDocs } from "./didban-sources";
import {
  applyLifecycleOverrides,
  defaultGovernance,
} from "./knowledge-lifecycle";
import { loadUploadedDocs } from "./knowledge-uploads";
import type { KnowledgeDoc, KnowledgeLifecycleStatus } from "./types";

const ROOT = path.join(process.cwd(), "data", "knowledge");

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

let cache: KnowledgeDoc[] | null = null;
let cacheAt = 0;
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

export async function loadKnowledge(): Promise<KnowledgeDoc[]> {
  const now = Date.now();
  if (cache && now - cacheAt < CACHE_TTL_MS) return cache;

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
    ...(await loadUploadedDocs()),
  ];

  const withOverrides = await applyLifecycleOverrides(docs);
  cache = withOverrides;
  cacheAt = now;
  return withOverrides;
}

export function invalidateKnowledgeCache() {
  cache = null;
  cacheAt = 0;
  void import("./embeddings")
    .then((m) => m.invalidateEmbeddingCache())
    .catch(() => undefined);
}
