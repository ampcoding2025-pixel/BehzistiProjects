import { mkdir, readFile } from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";
import { writeJsonAtomic, runtimeDir } from "@/lib/persist/atomic";

export type TaxonomyInquiryStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "needs_edit";

export type TaxonomyInquiry = {
  id: string;
  createdAt: string;
  updatedAt: string;
  status: TaxonomyInquiryStatus;
  source: "collect_demo" | "chat" | "manual";
  visitorName?: string;
  visitorContact?: string;
  /** Free-text citizen inquiry (from Didban sample or typed later). */
  inquiryText: string;
  didbanCaseId?: string;
  /** Taxonomy / request class recorded on the successful Didban case. */
  didbanTaxonomy?: string;
  subjectName?: string;
  departmentName?: string;
  /** Model suggestion — always preserved even if staff overrides. */
  modelSuggestedTaxonomy: string;
  modelRationale?: string;
  modelConfidence?: number;
  /** Staff choice (may match or differ from model). */
  staffTaxonomy?: string;
  staffNote?: string;
  reviewedBy?: string;
  reviewedAt?: string;
};

type Store = { items: TaxonomyInquiry[] };

const FILE = path.join(runtimeDir(), "taxonomy-inquiries.json");

async function load(): Promise<Store> {
  await mkdir(runtimeDir(), { recursive: true });
  try {
    const raw = await readFile(FILE, "utf8");
    const parsed = JSON.parse(raw) as Store;
    return { items: Array.isArray(parsed.items) ? parsed.items : [] };
  } catch {
    return { items: [] };
  }
}

async function save(store: Store) {
  await writeJsonAtomic(FILE, store);
}

export async function listTaxonomyInquiries(): Promise<TaxonomyInquiry[]> {
  return (await load()).items;
}

export async function getTaxonomyInquiry(
  id: string,
): Promise<TaxonomyInquiry | null> {
  const items = await listTaxonomyInquiries();
  return items.find((i) => i.id === id) || null;
}

export async function createTaxonomyInquiry(
  input: Omit<TaxonomyInquiry, "id" | "createdAt" | "updatedAt" | "status"> & {
    status?: TaxonomyInquiryStatus;
  },
): Promise<TaxonomyInquiry> {
  const now = new Date().toISOString();
  const item: TaxonomyInquiry = {
    id: `tax-${randomUUID().slice(0, 10)}`,
    createdAt: now,
    updatedAt: now,
    status: input.status || "pending",
    source: input.source,
    visitorName: input.visitorName,
    visitorContact: input.visitorContact,
    inquiryText: input.inquiryText,
    didbanCaseId: input.didbanCaseId,
    didbanTaxonomy: input.didbanTaxonomy,
    subjectName: input.subjectName,
    departmentName: input.departmentName,
    modelSuggestedTaxonomy: input.modelSuggestedTaxonomy,
    modelRationale: input.modelRationale,
    modelConfidence: input.modelConfidence,
    staffTaxonomy: input.staffTaxonomy,
    staffNote: input.staffNote,
  };
  const store = await load();
  store.items.unshift(item);
  await save(store);
  return item;
}

export async function updateTaxonomyInquiry(
  id: string,
  patch: Partial<
    Pick<
      TaxonomyInquiry,
      | "status"
      | "staffTaxonomy"
      | "staffNote"
      | "reviewedBy"
      | "modelSuggestedTaxonomy"
      | "modelRationale"
      | "modelConfidence"
      | "inquiryText"
    >
  >,
): Promise<TaxonomyInquiry> {
  const store = await load();
  const idx = store.items.findIndex((x) => x.id === id);
  if (idx < 0) throw new Error("TAXONOMY_INQUIRY_NOT_FOUND");
  const prev = store.items[idx];
  const next: TaxonomyInquiry = {
    ...prev,
    ...patch,
    // Never wipe model suggestion via accidental undefined
    modelSuggestedTaxonomy:
      patch.modelSuggestedTaxonomy ?? prev.modelSuggestedTaxonomy,
    updatedAt: new Date().toISOString(),
    reviewedAt:
      patch.status || patch.staffTaxonomy || patch.staffNote
        ? new Date().toISOString()
        : prev.reviewedAt,
  };
  store.items[idx] = next;
  await save(store);
  return next;
}
