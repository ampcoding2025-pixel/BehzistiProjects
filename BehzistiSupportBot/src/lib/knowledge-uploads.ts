import { mkdir, readFile } from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";
import { writeJsonAtomic, runtimeDir } from "@/lib/persist/atomic";
import { defaultGovernance } from "@/lib/knowledge-lifecycle";
import type {
  KnowledgeDoc,
  KnowledgeLifecycleStatus,
  KnowledgeShareTarget,
  KnowledgeSource,
} from "@/lib/types";
import type { ExtractionStatus } from "@/lib/ingest/extract";

export type KnowledgeVersionRecord = {
  version: string;
  status: KnowledgeLifecycleStatus;
  textSnapshot: string;
  at: string;
  by?: string;
  note?: string;
};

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
  /** Phase 2 — file ingest provenance */
  extractionStatus?: ExtractionStatus;
  originalFileName?: string;
  storedFileName?: string;
  mimeType?: string;
  /** Full native PDF text layer (may be broken BIDI) for reviewer comparison. */
  nativeText?: string;
  brokenPersianNative?: boolean;
  /** Approved per-page OCR/corrected text keyed by page number string. */
  pageCorrections?: Record<string, string>;
  /** Background OCR worker state */
  ocrJobStatus?: "idle" | "queued" | "processing" | "done" | "failed";
  /** 0–100 estimate of native vs OCR mismatch / broken layer */
  ocrMismatchPercent?: number;
  ocrPagesDone?: number;
  ocrPagesTotal?: number;
  lastTransitionNote?: string;
  lastTransitionBy?: string;
  versionHistory?: KnowledgeVersionRecord[];
  /** Owner SSO key / agent id */
  ownerId?: string;
  /** Shared with users / teams / roles / departments */
  shares?: KnowledgeShareTarget[];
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

export type UploadVisibilityPrincipal = {
  userKey: string;
  userKeys?: string[];
  role?: string;
  departmentIds?: string[];
  teamIds?: string[];
  departments?: import("@/lib/types").Department[];
  /** System-admin / auth bypass — all uploads eligible for RAG */
  seeAllUploads?: boolean;
};

export function uploadedItemToKnowledgeDoc(
  item: UploadedKnowledgeItem,
): KnowledgeDoc {
  return {
    id: item.id,
    source: item.source,
    title: item.title,
    text: item.text,
    tags: item.tags,
    appIds: item.appIds,
    categoryIds: item.categoryIds,
    governance: item.governance,
    meta: {
      origin: "upload",
      ownerId: item.ownerId || item.createdBy || "",
      shareCount: String((item.shares || []).length),
      ...(item.originalFileName
        ? { originalFileName: item.originalFileName }
        : {}),
      ...(item.extractionStatus
        ? { extractionStatus: item.extractionStatus }
        : {}),
      ...(item.mimeType ? { mimeType: item.mimeType } : {}),
    },
  };
}

export async function loadUploadedDocs(): Promise<KnowledgeDoc[]> {
  const items = await listUploads();
  return items.map(uploadedItemToKnowledgeDoc);
}

/**
 * When false, RAG includes every upload (ignore share/owner principal).
 * Temporary test switch — set `RAG_ENFORCE_UPLOAD_ACL=true` to restore ACL.
 */
export function enforceUploadAclForRag(): boolean {
  const raw = (process.env.RAG_ENFORCE_UPLOAD_ACL || "false").trim().toLowerCase();
  return raw === "true" || raw === "1" || raw === "yes";
}

/**
 * RAG-safe upload corpus:
 * - RAG_ENFORCE_UPLOAD_ACL=false → every upload (test mode)
 * - seeAllUploads → every upload
 * - principal → owner / share / hierarchy ACL (same as file list API)
 * - no principal → empty (anonymous chat never sees private uploads)
 */
export async function loadUploadedDocsForRag(
  principal?: UploadVisibilityPrincipal | null,
): Promise<KnowledgeDoc[]> {
  if (!enforceUploadAclForRag()) {
    return loadUploadedDocs();
  }
  if (!principal?.userKey && !principal?.seeAllUploads) {
    return [];
  }
  if (principal.seeAllUploads) {
    return loadUploadedDocs();
  }
  const items = await listUploadsVisibleTo(principal);
  return items.map(uploadedItemToKnowledgeDoc);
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
  effectiveFrom?: string;
  effectiveTo?: string;
  createdBy?: string;
  ownerId?: string;
  status?: KnowledgeLifecycleStatus;
  extractionStatus?: ExtractionStatus;
  originalFileName?: string;
  storedFileName?: string;
  mimeType?: string;
  nativeText?: string;
  brokenPersianNative?: boolean;
  ocrJobStatus?: UploadedKnowledgeItem["ocrJobStatus"];
  ocrMismatchPercent?: number;
  ocrPagesDone?: number;
  ocrPagesTotal?: number;
}): Promise<UploadedKnowledgeItem> {
  const title = input.title.trim();
  const text = input.text.trim();
  if (!title) throw new Error("TITLE_REQUIRED");
  const allowEmptyText =
    input.extractionStatus === "needs_ocr" ||
    input.ocrJobStatus === "queued" ||
    input.ocrJobStatus === "processing";
  if (!text && !allowEmptyText) {
    throw new Error("TITLE_AND_TEXT_REQUIRED");
  }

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
      effectiveFrom: input.effectiveFrom,
      effectiveTo: input.effectiveTo,
      validity: "authoritative",
    }),
    createdAt: now,
    updatedAt: now,
    createdBy: input.createdBy,
    ownerId: input.ownerId || input.createdBy,
    shares: [],
    extractionStatus: input.extractionStatus || (text ? "manual" : undefined),
    originalFileName: input.originalFileName,
    storedFileName: input.storedFileName,
    mimeType: input.mimeType,
    nativeText: input.nativeText,
    brokenPersianNative: input.brokenPersianNative,
    ocrJobStatus: input.ocrJobStatus,
    ocrMismatchPercent: input.ocrMismatchPercent,
    ocrPagesDone: input.ocrPagesDone,
    ocrPagesTotal: input.ocrPagesTotal,
    versionHistory: [],
  };

  const store = await loadStore();
  store.items.unshift(item);
  await saveStore(store);
  return item;
}

export async function getUploadById(
  id: string,
): Promise<UploadedKnowledgeItem | null> {
  const items = await listUploads();
  return items.find((x) => x.id === id) || null;
}

/** Patch OCR worker fields (and optional working text) on an upload. */
export async function patchUploadOcrFields(
  id: string,
  patch: {
    text?: string;
    nativeText?: string;
    brokenPersianNative?: boolean;
    extractionStatus?: ExtractionStatus;
    ocrJobStatus?: UploadedKnowledgeItem["ocrJobStatus"];
    ocrMismatchPercent?: number;
    ocrPagesDone?: number;
    ocrPagesTotal?: number;
  },
): Promise<UploadedKnowledgeItem> {
  const store = await loadStore();
  const idx = store.items.findIndex((x) => x.id === id);
  if (idx < 0) throw new Error("UPLOAD_NOT_FOUND");
  const prev = store.items[idx];
  store.items[idx] = {
    ...prev,
    text: typeof patch.text === "string" ? patch.text : prev.text,
    nativeText:
      typeof patch.nativeText === "string" ? patch.nativeText : prev.nativeText,
    brokenPersianNative:
      typeof patch.brokenPersianNative === "boolean"
        ? patch.brokenPersianNative
        : prev.brokenPersianNative,
    extractionStatus: patch.extractionStatus ?? prev.extractionStatus,
    ocrJobStatus: patch.ocrJobStatus ?? prev.ocrJobStatus,
    ocrMismatchPercent:
      typeof patch.ocrMismatchPercent === "number"
        ? patch.ocrMismatchPercent
        : prev.ocrMismatchPercent,
    ocrPagesDone:
      typeof patch.ocrPagesDone === "number"
        ? patch.ocrPagesDone
        : prev.ocrPagesDone,
    ocrPagesTotal:
      typeof patch.ocrPagesTotal === "number"
        ? patch.ocrPagesTotal
        : prev.ocrPagesTotal,
    updatedAt: new Date().toISOString(),
  };
  await saveStore(store);
  return store.items[idx];
}

export async function updateUploadText(
  id: string,
  text: string,
  opts?: { by?: string; extractionStatus?: ExtractionStatus },
): Promise<UploadedKnowledgeItem> {
  const store = await loadStore();
  const idx = store.items.findIndex((x) => x.id === id);
  if (idx < 0) throw new Error("UPLOAD_NOT_FOUND");
  const prev = store.items[idx];
  if (
    prev.governance.status === "published" ||
    prev.governance.status === "approved"
  ) {
    throw new Error("EDIT_LOCKED_AFTER_APPROVAL");
  }
  const trimmed = text.trim();
  if (!trimmed) throw new Error("TEXT_REQUIRED");
  const now = new Date().toISOString();
  store.items[idx] = {
    ...prev,
    text: trimmed,
    updatedAt: now,
    extractionStatus:
      opts?.extractionStatus ||
      (prev.extractionStatus === "needs_ocr" ? "manual" : prev.extractionStatus),
    lastTransitionBy: opts?.by || prev.lastTransitionBy,
  };
  await saveStore(store);
  return store.items[idx];
}

/** Approve OCR/corrected text for one PDF page and rebuild working document text. */
export async function approvePageCorrection(
  id: string,
  page: number,
  correctedText: string,
  opts?: { by?: string },
): Promise<UploadedKnowledgeItem> {
  const { joinPageCorrections } = await import("@/lib/ingest/pdf-pages");
  const store = await loadStore();
  const idx = store.items.findIndex((x) => x.id === id);
  if (idx < 0) throw new Error("UPLOAD_NOT_FOUND");
  const prev = store.items[idx];
  if (
    prev.governance.status === "published" ||
    prev.governance.status === "approved"
  ) {
    throw new Error("EDIT_LOCKED_AFTER_APPROVAL");
  }
  const pageNo = Math.max(1, Math.floor(page));
  const trimmed = correctedText.trim();
  if (!trimmed) throw new Error("TEXT_REQUIRED");
  const pageCorrections = {
    ...(prev.pageCorrections || {}),
    [String(pageNo)]: trimmed,
  };
  const now = new Date().toISOString();
  store.items[idx] = {
    ...prev,
    pageCorrections,
    text: joinPageCorrections(pageCorrections),
    updatedAt: now,
    extractionStatus: "ocr_ok",
    lastTransitionBy: opts?.by || prev.lastTransitionBy,
    lastTransitionNote: `page_correction:${pageNo}`,
  };
  await saveStore(store);
  return store.items[idx];
}

export async function setUploadShares(
  id: string,
  shares: KnowledgeShareTarget[],
  opts?: { by?: string; ownerId?: string },
): Promise<UploadedKnowledgeItem> {
  const store = await loadStore();
  const idx = store.items.findIndex((x) => x.id === id);
  if (idx < 0) throw new Error("UPLOAD_NOT_FOUND");
  const prev = store.items[idx];
  const now = new Date().toISOString();
  store.items[idx] = {
    ...prev,
    ownerId: opts?.ownerId || prev.ownerId || opts?.by,
    shares: shares.map((s) => ({
      ...s,
      sharedAt: s.sharedAt || now,
      sharedBy: s.sharedBy || opts?.by,
    })),
    updatedAt: now,
  };
  await saveStore(store);
  return store.items[idx];
}

/** Map uploader identity keys → AgentRole for hierarchy checks. */
export async function buildOwnerRoleIndex(opts?: {
  agents?: import("@/lib/types").LiveAgent[];
  directory?: import("@/lib/sso/directory").SsoDirectoryUser[];
}): Promise<Map<string, string>> {
  const { normalizeRole, roleRank } = await import("@/lib/roles");
  const { listSsoDirectoryUsers, ssoAclKey } = await import("@/lib/sso/directory");
  const { getRoutingStore } = await import("@/lib/routing");

  const agents = opts?.agents ?? (await getRoutingStore()).agents;
  const directory = opts?.directory ?? (await listSsoDirectoryUsers());
  const map = new Map<string, string>();

  const put = (raw: string | null | undefined, role: string) => {
    const k = String(raw || "")
      .trim()
      .toLowerCase();
    if (!k) return;
    const next = normalizeRole(role);
    const prev = map.get(k);
    if (!prev || roleRank(next) > roleRank(prev)) map.set(k, next);
  };

  for (const a of agents) {
    const role = normalizeRole(a.role);
    put(a.id, role);
    put(a.name, role);
    put(a.email, role);
  }
  for (const u of directory) {
    const role = normalizeRole(u.assignedRole || u.requestedRole || "viewer");
    put(u.key, role);
    put(ssoAclKey(u), role);
    put(u.id, role);
    put(u.userName, role);
    put(u.personalCode, role);
    put(u.nationalCode, role);
    put(u.email, role);
  }
  return map;
}

/** Uploads owned by or shared with the given principal / teams / role / depts / org nodes. */
export async function listUploadsVisibleTo(opts: {
  userKey: string;
  userKeys?: string[];
  role?: string;
  departmentIds?: string[];
  teamIds?: string[];
  /** Full department records (for hierarchy-aware org_node / department shares) */
  departments?: import("@/lib/types").Department[];
  /** Optional precomputed uploader→role map (مدیر > سرپرست > کارشناس > مشاهده‌گر). */
  ownerRoleByKey?: Map<string, string> | Record<string, string>;
}): Promise<UploadedKnowledgeItem[]> {
  const { departmentShareGrantsAccess, orgShareGrantsAccess } = await import(
    "@/lib/dept-hierarchy"
  );
  const {
    canViewUploadByOwnerRole,
    roleShareGrantsAccess,
  } = await import("@/lib/roles");
  const items = await listUploads();
  const teams = new Set(opts.teamIds || []);
  const depts = new Set(opts.departmentIds || []);
  const role = (opts.role || "").toLowerCase();
  const key = opts.userKey.toLowerCase();
  const userKeys = Array.from(
    new Set([key, ...(opts.userKeys || []).map((k) => k.toLowerCase())]),
  );
  const deptById = new Map((opts.departments || []).map((d) => [d.id, d]));

  const ownerRoles =
    opts.ownerRoleByKey instanceof Map
      ? opts.ownerRoleByKey
      : opts.ownerRoleByKey
        ? new Map(
            Object.entries(opts.ownerRoleByKey).map(([k, v]) => [
              k.toLowerCase(),
              v,
            ]),
          )
        : await buildOwnerRoleIndex();

  const ownerRoleOf = (ownerKey: string): string | undefined => {
    if (!ownerKey) return undefined;
    return ownerRoles.get(ownerKey);
  };

  return items.filter((item) => {
    const owner = (item.ownerId || item.createdBy || "").trim().toLowerCase();
    if (owner && userKeys.includes(owner)) return true;

    // Shared with everyone
    if ((item.shares || []).some((s) => s.type === "all")) return true;

    // Hierarchical visibility by uploader role (higher sees lower/equal).
    const ownerRole = ownerRoleOf(owner);
    if (ownerRole && canViewUploadByOwnerRole(role || opts.role, ownerRole)) {
      return true;
    }

    for (const s of item.shares || []) {
      const id = s.id;
      if (s.type === "all") return true;
      if (s.type === "user" && userKeys.includes(id.toLowerCase())) return true;
      if (s.type === "team" && (teams.has(s.id) || teams.has(id))) return true;
      if (s.type === "role" && roleShareGrantsAccess(role || opts.role, id)) {
        return true;
      }
      if (s.type === "department") {
        if (depts.has(s.id) || depts.has(id.toLowerCase())) return true;
        const dept = deptById.get(s.id);
        if (departmentShareGrantsAccess(s.id, dept, userKeys)) return true;
      }
      if (s.type === "org_node") {
        if (s.departmentId) {
          const dept = deptById.get(s.departmentId);
          if (dept && orgShareGrantsAccess(s, dept, userKeys)) return true;
        } else {
          for (const dept of deptById.values()) {
            if (orgShareGrantsAccess(s, dept, userKeys)) return true;
          }
        }
      }
    }
    return false;
  });
}

function bumpVersion(current?: string): string {
  const n = Number.parseInt(String(current || "1"), 10);
  if (!Number.isFinite(n) || n < 1) return "2";
  return String(n + 1);
}

export async function updateUploadStatus(
  id: string,
  status: KnowledgeLifecycleStatus,
  opts?: { note?: string; version?: string; by?: string },
): Promise<UploadedKnowledgeItem> {
  const store = await loadStore();
  const idx = store.items.findIndex((x) => x.id === id);
  if (idx < 0) throw new Error("UPLOAD_NOT_FOUND");
  const now = new Date().toISOString();
  const prev = store.items[idx];

  if (status === "published") {
    const cats =
      prev.categoryIds?.length
        ? prev.categoryIds
        : prev.governance.categoryIds || [];
    if (!cats.length) {
      throw new Error("CATEGORIES_REQUIRED_TO_PUBLISH");
    }
    if (!prev.text.trim()) {
      throw new Error("TEXT_REQUIRED_TO_PUBLISH");
    }
    if (prev.extractionStatus === "needs_ocr") {
      throw new Error("OCR_OR_MANUAL_TEXT_REQUIRED");
    }
  }

  const history = [...(prev.versionHistory || [])];
  let nextVersion = opts?.version || prev.governance.version || "1";

  // Immutable version snapshot when (re)publishing
  if (status === "published") {
    if (prev.governance.status === "published") {
      nextVersion = bumpVersion(prev.governance.version);
    } else if (
      prev.governance.status === "deprecated" ||
      prev.governance.status === "revoked"
    ) {
      nextVersion = bumpVersion(prev.governance.version);
    }
    history.push({
      version: nextVersion,
      status: "published",
      textSnapshot: prev.text,
      at: now,
      by: opts?.by,
      note: opts?.note,
    });
  }

  store.items[idx] = {
    ...prev,
    updatedAt: now,
    lastTransitionNote: opts?.note || prev.lastTransitionNote,
    lastTransitionBy: opts?.by || prev.lastTransitionBy,
    versionHistory: history,
    governance: {
      ...prev.governance,
      status,
      version: nextVersion,
      reviewedAt:
        status === "in_review" || status === "approved"
          ? now
          : prev.governance.reviewedAt,
      publishedAt: status === "published" ? now : prev.governance.publishedAt,
      revokedAt:
        status === "revoked" || status === "deprecated"
          ? now
          : prev.governance.revokedAt,
    },
  };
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

/** Import built-in fixtures (txt + Excel) for Phase 2 governance demo. */
export async function seedFixtureUploads(opts?: {
  createdBy?: string;
}): Promise<UploadedKnowledgeItem[]> {
  const { readFile, copyFile, mkdir: mk, access } = await import("fs/promises");
  const { join } = await import("path");
  const { extractKnowledgeFile } = await import("@/lib/ingest/extract");
  const fixtures: Array<{
    /** Path relative to process.cwd() */
    path: string;
    title: string;
    source: KnowledgeSource;
    categoryIds: string[];
    tags: string[];
    documentNumber: string;
    issuer: string;
  }> = [
    {
      path: join("data", "knowledge", "fixtures", "circ-1403-12-sla.txt"),
      title: "بخشنامه به‌روزرسانی فرآیند پاسخگویی به درخواست‌های خدمت",
      source: "circular",
      categoryIds: ["circular", "operations", "sla"],
      tags: ["پاسخگویی", "خدمت", "SLA"],
      documentNumber: "۱۴۰۳/۱۲",
      issuer: "سازمان بهزیستی کشور",
    },
    {
      path: join("data", "knowledge", "fixtures", "circ-1402-88-privacy.txt"),
      title: "بخشنامه محرمانگی اطلاعات مددجویان",
      source: "circular",
      categoryIds: ["circular", "privacy"],
      tags: ["محرمانگی", "حریم خصوصی"],
      documentNumber: "۱۴۰۲/۸۸",
      issuer: "سازمان بهزیستی کشور",
    },
    {
      path: join("data", "knowledge", "fixtures", "faq-001-register.txt"),
      title: "نحوه ثبت‌نام در سامانه خدمات بهزیستی",
      source: "faq",
      categoryIds: ["faq", "systems"],
      tags: ["ثبت‌نام", "سامانه"],
      documentNumber: "faq-001",
      issuer: "سازمان بهزیستی کشور",
    },
    {
      path: join("knowledge", "کدهایICF.xlsx"),
      title: "کدهای ICF (طبقه‌بندی بین‌المللی کارکرد، معلولیت و سلامت)",
      source: "law",
      categoryIds: ["law", "icf", "disability"],
      tags: ["ICF", "کد", "معلولیت"],
      documentNumber: "ICF-codes",
      issuer: "سازمان بهزیستی کشور",
    },
  ];

  const existing = await listUploads();
  const titles = new Set(existing.map((i) => i.title));
  const filesDir = join(runtimeDir(), "knowledge-files");
  await mk(filesDir, { recursive: true });
  const created: UploadedKnowledgeItem[] = [];

  for (const f of fixtures) {
    if (titles.has(f.title)) continue;
    const src = join(process.cwd(), f.path);
    try {
      await access(src);
    } catch {
      continue;
    }

    const originalName = f.path.split(/[/\\]/).pop() || f.path;
    const isText = /\.txt$/i.test(originalName);
    let text = "";
    let storedFileName: string | undefined;
    let mimeType = "text/plain";
    let extractionStatus: ExtractionStatus = "ok";

    if (isText) {
      text = (await readFile(src, "utf8")).trim();
      storedFileName = `${Date.now()}-${randomUUID().slice(0, 8)}.txt`;
      await copyFile(src, join(filesDir, storedFileName));
    } else {
      const buf = await readFile(src);
      const extracted = await extractKnowledgeFile({
        buffer: buf,
        originalName,
      });
      text = extracted.text;
      storedFileName = extracted.storedFileName;
      mimeType = extracted.mimeType;
      extractionStatus = extracted.status;
      if (!text) continue;
    }

    const item = await createUpload({
      source: f.source,
      title: f.title,
      text,
      tags: f.tags,
      categoryIds: f.categoryIds,
      documentNumber: f.documentNumber,
      issuer: f.issuer,
      createdBy: opts?.createdBy || "fixture-seed",
      status: "draft",
      extractionStatus,
      originalFileName: originalName,
      storedFileName,
      mimeType,
    });
    created.push(item);
    titles.add(f.title);
  }
  return created;
}
