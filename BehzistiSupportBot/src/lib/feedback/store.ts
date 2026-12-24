import { mkdir, readFile } from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";
import { writeJsonAtomic, runtimeDir } from "@/lib/persist/atomic";

export type FeedbackLabel =
  | "correct"
  | "incorrect"
  | "needs_knowledge"
  | "handoff_ok"
  | "unsafe";

export type FeedbackItem = {
  id: string;
  createdAt: string;
  sessionId?: string;
  question?: string;
  answerExcerpt?: string;
  label: FeedbackLabel;
  note?: string;
  createdBy?: string;
  status: "pending" | "approved" | "rejected" | "applied";
  /** When approved, optional golden-case draft */
  goldenDraft?: {
    question: string;
    expect: { mustAbstain?: boolean; minChunks?: number; preferredDocIds?: string[] };
  };
};

type Store = { items: FeedbackItem[] };

const FILE = path.join(runtimeDir(), "feedback.json");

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

export async function listFeedback(): Promise<FeedbackItem[]> {
  return (await load()).items;
}

export async function createFeedback(
  input: Omit<FeedbackItem, "id" | "createdAt" | "status"> & { status?: FeedbackItem["status"] },
): Promise<FeedbackItem> {
  const item: FeedbackItem = {
    id: `fb-${randomUUID().slice(0, 8)}`,
    createdAt: new Date().toISOString(),
    status: input.status || "pending",
    sessionId: input.sessionId,
    question: input.question,
    answerExcerpt: input.answerExcerpt,
    label: input.label,
    note: input.note,
    createdBy: input.createdBy,
    goldenDraft: input.goldenDraft,
  };
  const store = await load();
  store.items.unshift(item);
  await save(store);
  return item;
}

export async function setFeedbackStatus(
  id: string,
  status: FeedbackItem["status"],
): Promise<FeedbackItem> {
  const store = await load();
  const idx = store.items.findIndex((x) => x.id === id);
  if (idx < 0) throw new Error("FEEDBACK_NOT_FOUND");
  store.items[idx] = { ...store.items[idx], status };
  await save(store);
  return store.items[idx];
}
