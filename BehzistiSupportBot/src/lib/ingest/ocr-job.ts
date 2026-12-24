import { readFile } from "fs/promises";
import path from "path";
import { runtimeDir } from "@/lib/persist/atomic";
import { extractPdfForKnowledge } from "@/lib/ingest/extract";
import { computeOcrMismatchPercent } from "@/lib/ingest/persian-text-quality";
import {
  getUploadById,
  patchUploadOcrFields,
} from "@/lib/knowledge-uploads";
import { invalidateKnowledgeCache } from "@/lib/knowledge";

const UPLOAD_FILES_DIR = path.join(runtimeDir(), "knowledge-files");
const inflightOcrJobs = new Set<string>();
const ocrQueue: Array<{ id: string; force?: boolean }> = [];
let pumpingOcrQueue = false;

/** Queue one PDF OCR job; jobs run one at a time. */
export function scheduleUploadOcrJob(
  uploadId: string,
  opts?: { force?: boolean },
): void {
  if (!uploadId) return;
  if (inflightOcrJobs.has(uploadId)) return;
  if (ocrQueue.some((job) => job.id === uploadId)) return;
  ocrQueue.push({ id: uploadId, force: opts?.force });
  void pumpOcrQueue();
}

async function pumpOcrQueue(): Promise<void> {
  if (pumpingOcrQueue) return;
  pumpingOcrQueue = true;
  try {
    while (ocrQueue.length) {
      const next = ocrQueue.shift();
      if (!next) break;
      await runUploadOcrJob(next.id, { force: next.force });
    }
  } finally {
    pumpingOcrQueue = false;
    if (ocrQueue.length) void pumpOcrQueue();
  }
}

function isPdfUpload(item: {
  storedFileName?: string;
  originalFileName?: string;
  mimeType?: string;
}): boolean {
  const mime = (item.mimeType || "").toLowerCase();
  const name = `${item.originalFileName || ""} ${item.storedFileName || ""}`.toLowerCase();
  return mime === "application/pdf" || name.includes(".pdf");
}

/**
 * Background extraction for a stored PDF.
 * Uses the native text layer when it is readable, and OCRs only weak pages.
 */
export async function runUploadOcrJob(
  uploadId: string,
  opts?: { force?: boolean },
): Promise<void> {
  const item = await getUploadById(uploadId);
  if (!item?.storedFileName) return;
  if (!isPdfUpload(item)) return;
  if (
    !opts?.force &&
    item.ocrJobStatus === "done" &&
    (item.extractionStatus === "ocr_ok" || item.extractionStatus === "ok") &&
    (item.text || "").trim().length >= 40
  ) {
    return;
  }
  if (inflightOcrJobs.has(uploadId)) return;
  inflightOcrJobs.add(uploadId);

  await patchUploadOcrFields(uploadId, {
    ocrJobStatus: "processing",
    ocrPagesDone: 0,
    ocrPagesTotal: item.ocrPagesTotal || undefined,
  });

  try {
    const buf = await readFile(
      path.join(UPLOAD_FILES_DIR, item.storedFileName),
    );
    const extracted = await extractPdfForKnowledge(buf);
    const mismatch = computeOcrMismatchPercent(
      item.nativeText || extracted.nativeText || "",
      extracted.text || "",
    );

    if (!extracted.text) {
      await patchUploadOcrFields(uploadId, {
        ocrJobStatus: "failed",
        extractionStatus: "needs_ocr",
        ocrMismatchPercent: mismatch,
        ocrPagesDone: extracted.pagesOcrd,
        ocrPagesTotal: extracted.pageCount,
        nativeText: extracted.nativeText || item.nativeText,
      });
      return;
    }

    await patchUploadOcrFields(uploadId, {
      text: extracted.text,
      nativeText: extracted.nativeText || item.nativeText,
      brokenPersianNative: extracted.brokenPersian || undefined,
      extractionStatus: extracted.status === "ok" ? "ok" : "ocr_ok",
      ocrJobStatus: "done",
      ocrMismatchPercent: mismatch,
      ocrPagesDone: extracted.pagesOcrd || extracted.pageCount,
      ocrPagesTotal: extracted.pageCount,
    });
    invalidateKnowledgeCache();
  } catch (err) {
    console.error("[ocr-job]", uploadId, err);
    await patchUploadOcrFields(uploadId, {
      ocrJobStatus: "failed",
      extractionStatus: "needs_ocr",
    }).catch(() => undefined);
  } finally {
    inflightOcrJobs.delete(uploadId);
  }
}

let resumedQueuedOcrJobs = false;

/** Start queued OCR once per process, without blocking the caller. */
export function resumeQueuedOcrJobsSoon(): void {
  if (resumedQueuedOcrJobs) return;
  resumedQueuedOcrJobs = true;
  void resumeQueuedOcrJobs().catch((err) => {
    resumedQueuedOcrJobs = false;
    console.error("[ocr-resume]", err);
  });
}

/** Resume queued PDF OCR after restart or a missed background callback. */
export async function resumeQueuedOcrJobs(): Promise<void> {
  const { listUploads } = await import("@/lib/knowledge-uploads");
  const items = await listUploads();
  for (const item of items) {
    if (!item.storedFileName || !isPdfUpload(item)) continue;
    if (item.ocrJobStatus !== "queued" && item.ocrJobStatus !== "processing") {
      continue;
    }
    scheduleUploadOcrJob(item.id, { force: true });
  }
}
