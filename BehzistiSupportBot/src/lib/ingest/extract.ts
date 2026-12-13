import { mkdir, writeFile } from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";
import { runtimeDir } from "@/lib/persist/atomic";
import { isBrokenPersianPdfText } from "@/lib/ingest/persian-text-quality";

export type ExtractionStatus =
  | "ok"
  | "needs_ocr"
  | "ocr_ok"
  | "failed"
  | "manual";

export type ExtractResult = {
  text: string;
  status: ExtractionStatus;
  mimeType: string;
  originalName: string;
  storedFileName?: string;
  pageHints?: string[];
  warning?: string;
  /** Full native PDF text layer (may be broken BIDI); kept for review. */
  nativeText?: string;
  brokenPersianNative?: boolean;
};

export { isBrokenPersianPdfText } from "@/lib/ingest/persian-text-quality";

const UPLOAD_FILES_DIR = path.join(runtimeDir(), "knowledge-files");

function extOf(name: string): string {
  const i = name.lastIndexOf(".");
  return i >= 0 ? name.slice(i).toLowerCase() : "";
}

async function persistOriginal(
  buf: Buffer,
  originalName: string,
): Promise<string> {
  await mkdir(UPLOAD_FILES_DIR, { recursive: true });
  const safe = originalName.replace(/[^\w.\u0600-\u06FF-]+/g, "_").slice(0, 80);
  const stored = `${Date.now()}-${randomUUID().slice(0, 8)}${extOf(safe) || ".bin"}`;
  await writeFile(path.join(UPLOAD_FILES_DIR, stored), buf);
  return stored;
}

function pdfOcrMaxPages(): number {
  const raw = Number(process.env.PDF_OCR_MAX_PAGES || "8");
  if (!Number.isFinite(raw) || raw < 1) return 8;
  return Math.min(Math.floor(raw), 40);
}

async function extractPdf(buf: Buffer): Promise<{
  text: string;
  needsOcr: boolean;
  brokenPersian: boolean;
  pageCount: number;
}> {
  const { PDFParse } = await import("pdf-parse");
  const parser = new PDFParse({ data: new Uint8Array(buf) });
  try {
    const parsed = await parser.getText();
    const text = String(parsed?.text || "").replace(/\u0000/g, "").trim();
    const pages = Array.isArray(parsed?.pages) ? parsed.pages.length : 0;
    const brokenPersian = text.length > 0 && isBrokenPersianPdfText(text);
    // Empty / scanned / broken BIDI Persian layer → force page OCR
    const needsOcr =
      pages > 0 && (text.length < 40 || brokenPersian || !text);
    return { text, needsOcr, brokenPersian, pageCount: pages };
  } finally {
    await parser.destroy().catch(() => undefined);
  }
}

/** Render PDF pages to PNG and OCR with Persian+English (scanned PDFs). */
export async function ocrPdfPages(
  buf: Buffer,
  opts?: { maxPages?: number },
): Promise<{ text: string; pagesOcrd: number; totalPages: number; truncated: boolean }> {
  const { PDFParse } = await import("pdf-parse");
  const { createWorker } = await import("tesseract.js");
  const maxPages = opts?.maxPages ?? pdfOcrMaxPages();
  const parser = new PDFParse({ data: new Uint8Array(buf) });
  const worker = await createWorker(["fas", "eng"]);
  try {
    const shot = await parser.getScreenshot({
      imageBuffer: true,
      imageDataUrl: false,
      scale: 1.5,
      first: 1,
      last: maxPages,
    });
    const totalPages = shot.total || shot.pages.length;
    const pages = shot.pages || [];
    const parts: string[] = [];
    for (const page of pages) {
      if (!page?.data?.length) continue;
      const png = Buffer.from(page.data);
      const {
        data: { text },
      } = await worker.recognize(png);
      const cleaned = (text || "").trim();
      if (!cleaned) continue;
      parts.push(`--- صفحه ${page.pageNumber} ---\n${cleaned}`);
    }
    return {
      text: parts.join("\n\n").trim(),
      pagesOcrd: pages.length,
      totalPages,
      truncated: totalPages > pages.length,
    };
  } finally {
    await worker.terminate().catch(() => undefined);
    await parser.destroy().catch(() => undefined);
  }
}

async function extractDocx(buf: Buffer): Promise<string> {
  const mammoth = await import("mammoth");
  const result = await mammoth.extractRawText({ buffer: buf });
  return (result.value || "").trim();
}

async function extractSpreadsheet(buf: Buffer): Promise<string> {
  const XLSX = await import("xlsx");
  const wb = XLSX.read(buf, { type: "buffer", cellDates: true });
  const parts: string[] = [];
  for (const name of wb.SheetNames) {
    const sheet = wb.Sheets[name];
    if (!sheet) continue;
    const rows = XLSX.utils.sheet_to_json<(string | number | boolean | Date | null)[]>(
      sheet,
      { header: 1, defval: "", raw: false },
    ) as unknown as unknown[][];
    const lines: string[] = [];
    for (const row of rows) {
      if (!Array.isArray(row)) continue;
      const cells = row
        .map((c) => String(c ?? "").replace(/\s+/g, " ").trim())
        .filter((c) => c.length > 0);
      if (!cells.length) continue;
      // Prefer "code — title" when the sheet is a 2-column code table
      lines.push(cells.length === 2 ? `${cells[0]} — ${cells[1]}` : cells.join("\t"));
    }
    if (!lines.length) continue;
    if (wb.SheetNames.length > 1) parts.push(`## ${name}`);
    parts.push(lines.join("\n"));
  }
  return parts.join("\n\n").trim();
}

async function ocrImage(buf: Buffer): Promise<string> {
  const { createWorker } = await import("tesseract.js");
  const worker = await createWorker(["fas", "eng"]);
  try {
    const {
      data: { text },
    } = await worker.recognize(buf);
    return (text || "").trim();
  } finally {
    await worker.terminate();
  }
}

/**
 * Extract text from uploaded knowledge files (Phase 2).
 * Supports TXT, DOCX, XLSX/XLS/CSV, PDF (text layer + scanned via page OCR),
 * and images via Persian+English OCR.
 */
export async function extractKnowledgeFile(
  input: {
    buffer: Buffer;
    originalName: string;
    mimeType?: string;
  },
  opts?: {
    /** Skip sync OCR; caller runs background job (queued). */
    deferOcr?: boolean;
  },
): Promise<ExtractResult> {
  const originalName = input.originalName || "upload.bin";
  const ext = extOf(originalName);
  const mime =
    input.mimeType ||
    (ext === ".pdf"
      ? "application/pdf"
      : ext === ".docx"
        ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        : ext === ".xlsx"
          ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          : ext === ".xls"
            ? "application/vnd.ms-excel"
            : ext === ".csv"
              ? "text/csv"
              : ext === ".txt"
                ? "text/plain"
                : ext === ".png"
                  ? "image/png"
                  : ext === ".jpg" || ext === ".jpeg"
                    ? "image/jpeg"
                    : "application/octet-stream");

  const storedFileName = await persistOriginal(input.buffer, originalName);

  try {
    if (ext === ".txt" || (mime.startsWith("text/") && ext !== ".csv")) {
      const text = input.buffer.toString("utf8").replace(/^\uFEFF/, "").trim();
      if (!text) {
        return {
          text: "",
          status: "failed",
          mimeType: mime,
          originalName,
          storedFileName,
          warning: "فایل متنی خالی است",
        };
      }
      return {
        text,
        status: "ok",
        mimeType: mime,
        originalName,
        storedFileName,
      };
    }

    if (ext === ".docx") {
      const text = await extractDocx(input.buffer);
      if (!text) {
        return {
          text: "",
          status: "failed",
          mimeType: mime,
          originalName,
          storedFileName,
          warning: "استخراج متن از Word ناموفق بود",
        };
      }
      return {
        text,
        status: "ok",
        mimeType: mime,
        originalName,
        storedFileName,
      };
    }

    if (
      ext === ".xlsx" ||
      ext === ".xls" ||
      ext === ".csv" ||
      mime.includes("spreadsheet") ||
      mime === "application/vnd.ms-excel" ||
      mime === "text/csv"
    ) {
      const text = await extractSpreadsheet(input.buffer);
      if (!text) {
        return {
          text: "",
          status: "failed",
          mimeType: mime,
          originalName,
          storedFileName,
          warning: "استخراج متن از Excel ناموفق بود یا فایل خالی است",
        };
      }
      return {
        text,
        status: "ok",
        mimeType: mime,
        originalName,
        storedFileName,
      };
    }

    if (ext === ".pdf") {
      const { text, needsOcr, brokenPersian, pageCount } = await extractPdf(
        input.buffer,
      );
      if (!needsOcr) {
        return {
          text,
          status: "ok",
          mimeType: mime,
          originalName,
          storedFileName,
          pageHints: pageCount ? [`pages:${pageCount}`] : undefined,
        };
      }

      // Scanned / empty / broken Persian BIDI → OCR (sync or deferred background job)
      const nativeText = text || undefined;
      if (opts?.deferOcr) {
        return {
          text: "",
          status: "needs_ocr",
          mimeType: mime,
          originalName,
          storedFileName,
          nativeText,
          brokenPersianNative: brokenPersian || undefined,
          pageHints: pageCount ? [`total_pages:${pageCount}`] : undefined,
          warning:
            "فایل ذخیره شد — OCR در پس‌زمینه اجرا می‌شود؛ وضعیت را در جدول ببینید",
        };
      }
      try {
        const ocr = await ocrPdfPages(input.buffer);
        if (ocr.text) {
          const warnParts = [
            brokenPersian
              ? "لایه متن PDF فارسی معیوب است — متن کاری از OCR است؛ متن خام کامل برای بازبینی نگه داشته شد"
              : "متن از PDF اسکن‌شده با OCR فارسی/انگلیسی استخراج شد — لطفاً در مرحله بررسی اصلاح کنید",
          ];
          if (ocr.truncated) {
            warnParts.push(
              `OCR فقط ${ocr.pagesOcrd} صفحه از ${ocr.totalPages} — متن خام کامل در حالت «متن خام PDF» قابل مشاهده است`,
            );
          }
          return {
            text: ocr.text,
            status: "ocr_ok",
            mimeType: mime,
            originalName,
            storedFileName,
            nativeText: brokenPersian ? nativeText : undefined,
            brokenPersianNative: brokenPersian || undefined,
            pageHints: [
              `ocr_pages:${ocr.pagesOcrd}`,
              `total_pages:${ocr.totalPages}`,
              ...(brokenPersian ? ["kept_broken_native_text"] : []),
            ],
            warning: warnParts.join(" — "),
          };
        }
      } catch (ocrErr) {
        return {
          text: brokenPersian ? "" : text || "",
          status: "needs_ocr",
          mimeType: mime,
          originalName,
          storedFileName,
          nativeText: brokenPersian ? nativeText : undefined,
          brokenPersianNative: brokenPersian || undefined,
          warning:
            ocrErr instanceof Error
              ? `OCR خودکار ناموفق بود: ${ocrErr.message}`
              : "OCR خودکار ناموفق بود — متن را دستی وارد کنید",
        };
      }

      return {
        text: brokenPersian ? "" : text || "",
        status: "needs_ocr",
        mimeType: mime,
        originalName,
        storedFileName,
        nativeText: brokenPersian ? nativeText : undefined,
        brokenPersianNative: brokenPersian || undefined,
        warning: brokenPersian
          ? "لایه متن PDF فارسی به‌هم‌ریخته است — متن خام کامل برای بازبینی ذخیره شد؛ OCR متنی برنگرداند"
          : "PDF اسکن‌شده بدون متن قابل استخراج — متن را دستی وارد کنید یا تصویر صفحات را بارگذاری کنید",
      };
    }

    if (ext === ".png" || ext === ".jpg" || ext === ".jpeg" || mime.startsWith("image/")) {
      const text = await ocrImage(input.buffer);
      if (!text) {
        return {
          text: "",
          status: "failed",
          mimeType: mime,
          originalName,
          storedFileName,
          warning: "OCR فارسی/انگلیسی متنی برنگرداند",
        };
      }
      return {
        text,
        status: "ocr_ok",
        mimeType: mime,
        originalName,
        storedFileName,
      };
    }

    return {
      text: "",
      status: "failed",
      mimeType: mime,
      originalName,
      storedFileName,
      warning: `فرمت پشتیبانی نمی‌شود: ${ext || mime}`,
    };
  } catch (err) {
    return {
      text: "",
      status: "failed",
      mimeType: mime,
      originalName,
      storedFileName,
      warning: err instanceof Error ? err.message : "extraction_failed",
    };
  }
}

export const KNOWLEDGE_UPLOAD_ACCEPT =
  ".pdf,.docx,.xlsx,.xls,.csv,.txt,.png,.jpg,.jpeg,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv,text/plain,image/png,image/jpeg";