import { mkdir, writeFile } from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";
import { runtimeDir } from "@/lib/persist/atomic";
import {
  isBrokenPersianPdfText,
  normalizePdfText,
  pdfTextReadabilityScore,
} from "@/lib/ingest/persian-text-quality";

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
  /** True when some PDF pages still need OCR after native extraction. */
  needsOcr?: boolean;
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
  const raw = Number(process.env.PDF_OCR_MAX_PAGES || "160");
  if (!Number.isFinite(raw) || raw < 1) return 160;
  return Math.min(Math.floor(raw), 180);
}

function pageLooksUsable(text: string): boolean {
  const cleaned = normalizePdfText(text);
  if (cleaned.length < 40) return false;
  if (isBrokenPersianPdfText(cleaned)) return false;
  const letters = (cleaned.match(/[\u0600-\u06FF]/g) || []).length;
  if (letters >= 40 && pdfTextReadabilityScore(cleaned) <= 0) return false;
  return true;
}

function formatPage(pageNumber: number, text: string): string {
  return `--- صفحه ${pageNumber} ---\n${normalizePdfText(text)}`;
}

type PdfPageNative = {
  pageNumber: number;
  raw: string;
  text: string;
  usable: boolean;
};

async function readPdfNativePages(buf: Buffer): Promise<{
  pages: PdfPageNative[];
  rawJoined: string;
  pageCount: number;
}> {
  const { PDFParse } = await import("pdf-parse");
  const parser = new PDFParse({ data: new Uint8Array(buf) });
  try {
    const parsed = await parser.getText();
    const rawPages = Array.isArray(parsed?.pages) ? parsed.pages : [];
    const pages: PdfPageNative[] = rawPages.map((page, idx) => {
      const raw = String(page?.text || "").replace(/\u0000/g, "");
      const text = normalizePdfText(raw);
      return {
        pageNumber: Number(page?.num) || idx + 1,
        raw,
        text,
        usable: pageLooksUsable(text),
      };
    });
    const rawJoined = String(parsed?.text || "").replace(/\u0000/g, "").trim();
    return {
      pages,
      rawJoined,
      pageCount: pages.length || Number(parsed?.total) || 0,
    };
  } finally {
    await parser.destroy().catch(() => undefined);
  }
}

/** Render PDF pages to PNG and OCR with Persian+English (scanned / broken pages). */
export async function ocrPdfPages(
  buf: Buffer,
  opts?: { maxPages?: number; pages?: number[] },
): Promise<{
  text: string;
  pagesOcrd: number;
  totalPages: number;
  truncated: boolean;
  pageTexts: Record<number, string>;
}> {
  const { PDFParse } = await import("pdf-parse");
  const { createWorker } = await import("tesseract.js");
  const maxPages = opts?.maxPages ?? pdfOcrMaxPages();
  const parser = new PDFParse({ data: new Uint8Array(buf) });
  const worker = await createWorker(["fas", "eng"]);
  try {
    const wanted = (opts?.pages || [])
      .map((n) => Math.floor(n))
      .filter((n) => n >= 1);
    const shot = await parser.getScreenshot({
      imageBuffer: true,
      imageDataUrl: false,
      scale: 1.8,
      ...(wanted.length
        ? { partial: wanted.slice(0, maxPages) }
        : { first: 1, last: maxPages }),
    });
    const totalPages = shot.total || shot.pages.length;
    const pages = shot.pages || [];
    const parts: string[] = [];
    const pageTexts: Record<number, string> = {};
    for (const page of pages) {
      if (!page?.data?.length) continue;
      const png = Buffer.from(page.data);
      const {
        data: { text },
      } = await worker.recognize(png);
      const cleaned = normalizePdfText(text || "");
      if (!cleaned) continue;
      pageTexts[page.pageNumber] = cleaned;
      parts.push(`--- صفحه ${page.pageNumber} ---\n${cleaned}`);
    }
    return {
      text: parts.join("\n\n").trim(),
      pagesOcrd: pages.length,
      totalPages,
      truncated: wanted.length
        ? wanted.length > pages.length
        : totalPages > pages.length,
      pageTexts,
    };
  } finally {
    await worker.terminate().catch(() => undefined);
    await parser.destroy().catch(() => undefined);
  }
}

/**
 * Prefer the PDF text layer after NFKC cleanup (ChatGPT-style).
 * OCR only pages whose native text is missing or still garbled.
 */
export async function extractPdfForKnowledge(
  buf: Buffer,
  opts?: { deferOcr?: boolean; maxPages?: number },
): Promise<{
  text: string;
  nativeText: string;
  status: ExtractionStatus;
  brokenPersian: boolean;
  pageCount: number;
  pagesOcrd: number;
  needsOcr: boolean;
  warning?: string;
}> {
  const native = await readPdfNativePages(buf);
  const nativeJoined = native.pages
    .filter((p) => (p.text || p.raw || "").trim())
    .map((p) => formatPage(p.pageNumber, p.raw || p.text))
    .join("\n\n")
    .trim();
  const weakPages = native.pages
    .filter((p) => !p.usable)
    .map((p) => p.pageNumber);
  const brokenPersian = native.pages.some(
    (p) => p.raw && isBrokenPersianPdfText(p.raw) && !p.usable,
  );

  if (native.pageCount > 0 && weakPages.length === 0) {
    return {
      text: nativeJoined,
      nativeText: native.rawJoined || nativeJoined,
      status: "ok",
      brokenPersian: false,
      pageCount: native.pageCount,
      pagesOcrd: 0,
      needsOcr: false,
    };
  }

  // Keep every native page that has text so chat can answer before OCR finishes.
  const nativeFallbackText = nativeJoined;

  if (opts?.deferOcr) {
    return {
      text: nativeFallbackText,
      nativeText: native.rawJoined || nativeJoined,
      status: nativeFallbackText ? "ok" : "needs_ocr",
      brokenPersian: brokenPersian || weakPages.length > 0,
      pageCount: native.pageCount,
      pagesOcrd: 0,
      needsOcr: weakPages.length > 0 || native.pageCount === 0,
      warning:
        weakPages.length > 0
          ? "متن بومی PDF نگه داشته شد؛ OCR صفحات ناقص در پس‌زمینه اجرا می‌شود"
          : "فایل ذخیره شد — OCR در پس‌زمینه اجرا می‌شود؛ وضعیت را در جدول ببینید",
    };
  }

  try {
    const ocr = await ocrPdfPages(buf, {
      maxPages: opts?.maxPages,
      pages: weakPages.length ? weakPages : undefined,
    });
      const mergedPages = native.pages.map((page) => {
      const ocrText = ocr.pageTexts[page.pageNumber] || "";
      const nativeScore = pdfTextReadabilityScore(page.text);
      const ocrScore = pdfTextReadabilityScore(ocrText);
      const nativeBroken = !page.usable || isBrokenPersianPdfText(page.text);
      const ocrBroken = !ocrText || isBrokenPersianPdfText(ocrText);
      const useOcr =
        Boolean(ocrText) &&
        (!page.text ||
          (nativeBroken && !ocrBroken && nativeScore < 8) ||
          ocrScore >= nativeScore + 2 ||
          (nativeBroken && ocrScore > nativeScore));
      const chosen = useOcr ? ocrText : page.text || ocrText;
      return {
        pageNumber: page.pageNumber,
        text: chosen,
        usedOcr: useOcr,
      };
    });
    const merged = mergedPages
      .map((page) => (page.text ? formatPage(page.pageNumber, page.text) : ""))
      .filter(Boolean)
      .join("\n\n")
      .trim();

    if (merged) {
      const usedOcr = mergedPages.some((page) => page.usedOcr);
      const stillBroken = mergedPages.some(
        (page) => page.text && isBrokenPersianPdfText(page.text),
      );
      return {
        text: merged,
        nativeText: native.rawJoined || nativeJoined,
        status: usedOcr ? "ocr_ok" : "ok",
        brokenPersian: stillBroken,
        pageCount: native.pageCount || ocr.totalPages,
        pagesOcrd: ocr.pagesOcrd,
        needsOcr: false,
        warning: usedOcr
          ? "متن صفحات سالم از لایه PDF خوانده شد؛ صفحات اسکن/خراب با OCR تکمیل شد"
          : undefined,
      };
    }
  } catch (ocrErr) {
    return {
      text: nativeFallbackText,
      nativeText: native.rawJoined || nativeJoined,
      status: nativeFallbackText ? "ok" : "needs_ocr",
      brokenPersian,
      pageCount: native.pageCount,
      pagesOcrd: 0,
      needsOcr: weakPages.length > 0 && !nativeFallbackText,
      warning:
        ocrErr instanceof Error
          ? `OCR خودکار ناموفق بود: ${ocrErr.message}`
          : "OCR خودکار ناموفق بود — متن را دستی وارد کنید",
    };
  }

  return {
    text: nativeFallbackText,
    nativeText: native.rawJoined || nativeJoined,
    status: nativeFallbackText ? "ok" : "needs_ocr",
    brokenPersian,
    pageCount: native.pageCount,
    pagesOcrd: 0,
    needsOcr: weakPages.length > 0 && !nativeFallbackText,
    warning: nativeFallbackText
      ? undefined
      : "PDF بدون متن قابل استخراج — متن را دستی وارد کنید یا تصویر صفحات را بارگذاری کنید",
  };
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

    if (ext === ".pdf" || mime === "application/pdf") {
      const pdf = await extractPdfForKnowledge(input.buffer, {
        deferOcr: opts?.deferOcr,
      });
      return {
        text: pdf.text,
        status: pdf.needsOcr && !pdf.text ? "needs_ocr" : pdf.status,
        mimeType: mime,
        originalName,
        storedFileName,
        nativeText: pdf.nativeText || undefined,
        brokenPersianNative: pdf.brokenPersian || undefined,
        pageHints: [
          `pages:${pdf.pageCount}`,
          ...(pdf.pagesOcrd ? [`ocr_pages:${pdf.pagesOcrd}`] : []),
        ],
        warning: pdf.warning,
        needsOcr: pdf.needsOcr,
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