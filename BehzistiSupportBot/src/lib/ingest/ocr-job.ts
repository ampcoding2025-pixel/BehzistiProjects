import { readFile } from "fs/promises";
import path from "path";
import { runtimeDir } from "@/lib/persist/atomic";
import { ocrPdfPages } from "@/lib/ingest/extract";
import { computeOcrMismatchPercent } from "@/lib/ingest/persian-text-quality";
import {
  getUploadById,
  patchUploadOcrFields,
} from "@/lib/knowledge-uploads";
import { invalidateKnowledgeCache } from "@/lib/knowledge";

const UPLOAD_FILES_DIR = path.join(runtimeDir(), "knowledge-files");

/**
 * Background OCR for a stored upload (PDF). Updates ocrJobStatus + mismatch %.
 */
export async function runUploadOcrJob(uploadId: string): Promise<void> {
  const item = await getUploadById(uploadId);
  if (!item?.storedFileName) return;
  if (item.ocrJobStatus === "done" && item.extractionStatus === "ocr_ok") {
    return;
  }

  await patchUploadOcrFields(uploadId, {
    ocrJobStatus: "processing",
    ocrPagesDone: 0,
    ocrPagesTotal: item.ocrPagesTotal || undefined,
  });

  try {
    const buf = await readFile(
      path.join(UPLOAD_FILES_DIR, item.storedFileName),
    );
    const ocr = await ocrPdfPages(buf);
    const mismatch = computeOcrMismatchPercent(
      item.nativeText || "",
      ocr.text || "",
    );

    if (!ocr.text) {
      await patchUploadOcrFields(uploadId, {
        ocrJobStatus: "failed",
        extractionStatus: "needs_ocr",
        ocrMismatchPercent: mismatch,
        ocrPagesDone: ocr.pagesOcrd,
        ocrPagesTotal: ocr.totalPages,
      });
      return;
    }

    await patchUploadOcrFields(uploadId, {
      text: ocr.text,
      extractionStatus: "ocr_ok",
      ocrJobStatus: "done",
      ocrMismatchPercent: mismatch,
      ocrPagesDone: ocr.pagesOcrd,
      ocrPagesTotal: ocr.totalPages,
    });
    invalidateKnowledgeCache();
  } catch (err) {
    console.error("[ocr-job]", uploadId, err);
    await patchUploadOcrFields(uploadId, {
      ocrJobStatus: "failed",
      extractionStatus: "needs_ocr",
    }).catch(() => undefined);
  }
}
