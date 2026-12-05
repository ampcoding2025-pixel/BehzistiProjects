import { mkdir, readFile } from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";
import { writeJsonAtomic, runtimeDir } from "@/lib/persist/atomic";
import { defaultGovernance } from "@/lib/knowledge-lifecycle";
import type { KnowledgeDoc, KnowledgeLifecycleStatus, KnowledgeSource } from "@/lib/types";

export type UploadedKnowledgeItem = {
  id: string;
  source: KnowledgeSource;
  title: string;
  text: string;
  tags: string[];
  appIds: string[];
  categoryIds: string[];
  governance: KnowledgeDoc["governance"];
  createdAt: string;
  updatedAt: string;
  createdBy?: string;
};

type UploadStore = { items: UploadedKnowledgeItem[] };

const FILE = path.join(runtimeDir(), "knowledge-uploads.json");

async function loadStore(): Promise<UploadStore> {
  await mkdir(runtimeDir(), { recursive: true });
  try {
    const raw = await readFile(FILE, "utf8");
    const parsed = JSON.parse(raw) as UploadStore;
    return { items: Array.isArray(parsed.items) ? parsed.items : [] };
  } catch {
    return { items: [] };
  }
}

async function saveStore(store: UploadStore): Promise<void> {
  await writeJsonAtomic(FILE, store);
}

export async function listUploads(): Promise<UploadedKnowledgeItem[]> {
  return (await loadStore()).items;
}

export async function loadUploadedDocs(): Promise<KnowledgeDoc[]> {
  const items = await listUploads();
  return items.map((item) => ({
    id: item.id,
    source: item.source,
    title: item.title,
    text: item.text,
    tags: item.tags,
    appIds: item.appIds,
    categoryIds: item.categoryIds,
    governance: item.governance,
    meta: { origin: "upload" },
  }));
}

export async function createUpload(input: {
  source?: KnowledgeSource;
  title: string;
  text: string;
  tags?: string[];
  appIds?: string[];
  categoryIds?: string[];
  documentNumber?: string;
  issuer?: string;
  owner?: string;
  createdBy?: string;
  status?: KnowledgeLifecycleStatus;
}): Promise<UploadedKnowledgeItem> {
  const title = input.title.trim();
  const text = input.text.trim();
  if (!title || !text) throw new Error("TITLE_AND_TEXT_REQUIRED");

  const now = new Date().toISOString();
  const item: UploadedKnowledgeItem = {
    id: `upload-${randomUUID().slice(0, 8)}`,
    source: input.source || "faq",
    title,
    text,
    tags: input.tags?.map((t) => t.trim()).filter(Boolean) || [],
    appIds: input.appIds?.length ? input.appIds : ["*"],
    categoryIds: input.categoryIds || [],
    governance: defaultGovernance({
      status: input.status || "draft",
      version: "1",
      documentNumber: input.documentNumber,
      issuer: input.issuer,
      owner: input.owner || input.createdBy,
      categoryIds: input.categoryIds,
      validity: "authoritative",
    }),
    createdAt: now,
    updatedAt: now,
    createdBy: input.createdBy,
  };

  const store = await loadStore();
  store.items.unshift(item);
  await saveStore(store);
  return item;
}

export async function updateUploadStatus(
  id: string,
  status: KnowledgeLifecycleStatus,
  opts?: { note?: string; version?: string },
): Promise<UploadedKnowledgeItem> {
  const store = await loadStore();
  const idx = store.items.findIndex((x) => x.id === id);
  if (idx < 0) throw new Error("UPLOAD_NOT_FOUND");
  const now = new Date().toISOString();
  const prev = store.items[idx];
  store.items[idx] = {
    ...prev,
    updatedAt: now,
    governance: {
      ...prev.governance,
      status,
      version: opts?.version || prev.governance.version,
      reviewedAt: status === "in_review" || status === "approved" ? now : prev.governance.reviewedAt,
      publishedAt: status === "published" ? now : prev.governance.publishedAt,
      revokedAt:
        status === "revoked" || status === "deprecated" ? now : prev.governance.revokedAt,
    },
  };
  void opts?.note;
  await saveStore(store);
  return store.items[idx];
}

/** Allowed lifecycle transitions for uploaded docs. */
export function canTransition(
  from: KnowledgeLifecycleStatus,
  to: KnowledgeLifecycleStatus,
): boolean {
  const edges: Record<KnowledgeLifecycleStatus, KnowledgeLifecycleStatus[]> = {
    draft: ["in_review", "revoked"],
    in_review: ["approved", "draft", "revoked"],
    approved: ["published", "in_review", "revoked"],
    published: ["deprecated", "revoked"],
    deprecated: ["published", "revoked"],
    revoked: ["draft"],
  };
  return edges[from]?.includes(to) ?? false;
}
