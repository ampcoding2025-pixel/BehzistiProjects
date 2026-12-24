/**
 * Re-extract stored PDF uploads with NFKC native text (ChatGPT-style).
 * Usage:
 *   node scripts/reindex-pdf-uploads.mjs           # native text only
 *   node scripts/reindex-pdf-uploads.mjs --ocr     # native + OCR weak pages
 */
import { copyFile, readFile, writeFile } from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const { PDFParse } = require("pdf-parse");

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const RUNTIME = path.join(ROOT, "data", "runtime");
const STORE = path.join(RUNTIME, "knowledge-uploads.json");
const FILES = path.join(RUNTIME, "knowledge-files");
const WITH_OCR = process.argv.includes("--ocr");
const MAX_OCR_PAGES = Math.min(
  180,
  Math.max(1, Number(process.env.PDF_OCR_MAX_PAGES || 160) || 160),
);

function stripPdfPageMarkers(text) {
  return String(text || "")
    .replace(/\u0000/g, "")
    .replace(/\n--\s*\d+\s+of\s+\d+\s*--\n/gi, "\n")
    .trim();
}

function normalizePdfText(text) {
  return stripPdfPageMarkers(text)
    .normalize("NFKC")
    .replace(/\u064A/g, "\u06CC")
    .replace(/\u0643/g, "\u06A9")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const ARABIC_PRESENTATION = /[\uFB50-\uFDFF\uFE70-\uFEFF]/g;
const REVERSED_PERSIAN =
  /تنمعاو|یخشنب|یخشنبت|نامزاس|بیشهزی|سالمت|معلوالن|سالمتطبقه|بندی\s*کنگره|بندی\s*دیویی/;

function countPres(text) {
  return (String(text || "").match(ARABIC_PRESENTATION) || []).length;
}

function doubledLetterRatio(text) {
  const letters = text.match(/[\u0600-\u06FF]/g) || [];
  if (letters.length < 40) return 0;
  const doubles = text.match(/([\u0600-\u06FF])\1/g) || [];
  return doubles.length / letters.length;
}

function isBrokenPersianPdfText(text) {
  const cleaned = normalizePdfText(text);
  if (!cleaned || cleaned.length < 24) return true;
  const control = (cleaned.match(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g) || [])
    .length;
  if (control >= 8) return true;
  const presentation = countPres(cleaned);
  const persianChars = cleaned.match(/[\u0600-\u06FF]/g) || [];
  if (presentation >= 40) return true;
  if (
    presentation >= 12 &&
    presentation >= Math.max(24, persianChars.length * 0.35)
  ) {
    return true;
  }
  if (REVERSED_PERSIAN.test(cleaned)) return true;
  if (doubledLetterRatio(cleaned) >= 0.07) return true;
  const tatweel = (cleaned.match(/ـ/g) || []).length;
  if (persianChars.length >= 40 && tatweel / persianChars.length >= 0.04) {
    return true;
  }
  if (persianChars.length < 24) {
    const digits = (cleaned.match(/\d/g) || []).length;
    return digits < 8 && cleaned.length > 80;
  }
  return false;
}

function pageLooksUsable(text) {
  const cleaned = normalizePdfText(text);
  if (cleaned.length < 40) return false;
  return !isBrokenPersianPdfText(cleaned);
}

function formatPage(pageNumber, text) {
  return `--- صفحه ${pageNumber} ---\n${normalizePdfText(text)}`;
}

async function readNative(buf) {
  const parser = new PDFParse({ data: new Uint8Array(buf) });
  try {
    const parsed = await parser.getText();
    const rawPages = Array.isArray(parsed?.pages) ? parsed.pages : [];
    const pages = rawPages.map((page, idx) => {
      const raw = String(page?.text || "").replace(/\u0000/g, "");
      const text = normalizePdfText(raw);
      return {
        pageNumber: Number(page?.num) || idx + 1,
        raw,
        text,
        usable: pageLooksUsable(text),
      };
    });
    return {
      pages,
      rawJoined: String(parsed?.text || "").replace(/\u0000/g, "").trim(),
      pageCount: pages.length || Number(parsed?.total) || 0,
    };
  } finally {
    await parser.destroy().catch(() => undefined);
  }
}

async function ocrPages(buf, pages) {
  const { createWorker } = require("tesseract.js");
  const parser = new PDFParse({ data: new Uint8Array(buf) });
  const worker = await createWorker(["fas", "eng"]);
  const pageTexts = {};
  try {
    const wanted = pages.slice(0, MAX_OCR_PAGES);
    const shot = await parser.getScreenshot({
      imageBuffer: true,
      imageDataUrl: false,
      scale: 1.8,
      partial: wanted,
    });
    for (const page of shot.pages || []) {
      if (!page?.data?.length) continue;
      const {
        data: { text },
      } = await worker.recognize(Buffer.from(page.data));
      const cleaned = normalizePdfText(text || "");
      if (cleaned) pageTexts[page.pageNumber] = cleaned;
      process.stdout.write(`    OCR page ${page.pageNumber}\n`);
    }
    return pageTexts;
  } finally {
    await worker.terminate().catch(() => undefined);
    await parser.destroy().catch(() => undefined);
  }
}

function isPdfItem(item) {
  const mime = String(item.mimeType || "");
  const name = String(item.originalFileName || item.storedFileName || "");
  return mime.includes("pdf") || /\.pdf$/i.test(name) || /\.bin$/i.test(item.storedFileName || "");
}

async function main() {
  const store = JSON.parse(await readFile(STORE, "utf8"));
  const items = store.items || [];
  const backup = `${STORE}.bak-reindex-${Date.now()}`;
  await copyFile(STORE, backup);
  console.log("backup", backup);

  for (const item of items) {
    if (!item.storedFileName || !isPdfItem(item)) continue;
    const filePath = path.join(FILES, item.storedFileName);
    let buf;
    try {
      buf = await readFile(filePath);
    } catch {
      console.log("missing file", item.id, item.storedFileName);
      continue;
    }
    if (buf.slice(0, 4).toString() !== "%PDF") {
      console.log("skip non-pdf", item.id, item.storedFileName);
      continue;
    }

    console.log("extract", item.id, item.originalFileName || item.title);
    const native = await readNative(buf);
    const weakPages = native.pages.filter((p) => !p.usable).map((p) => p.pageNumber);
    let pageTexts = {};
    if (WITH_OCR && weakPages.length) {
      console.log("  weak pages", weakPages.join(","));
      pageTexts = await ocrPages(buf, weakPages);
    }

    const text = native.pages
      .map((page) => {
        if (page.usable) return formatPage(page.pageNumber, page.text);
        const ocrText = pageTexts[page.pageNumber];
        if (ocrText) return formatPage(page.pageNumber, ocrText);
        if (page.text) return formatPage(page.pageNumber, page.text);
        return "";
      })
      .filter(Boolean)
      .join("\n\n")
      .trim();

    const usedOcr = Object.keys(pageTexts).length > 0;
    item.text = text;
    item.nativeText = native.rawJoined || text;
    item.brokenPersianNative = weakPages.length > 0;
    item.extractionStatus = usedOcr ? "ocr_ok" : text ? "ok" : "needs_ocr";
    item.ocrJobStatus = WITH_OCR || weakPages.length === 0 ? "done" : "queued";
    item.ocrPagesDone = usedOcr
      ? Object.keys(pageTexts).length
      : native.pageCount;
    item.ocrPagesTotal = native.pageCount;
    item.ocrMismatchPercent = 0;
    item.updatedAt = new Date().toISOString();
    console.log(
      "  pages",
      native.pageCount,
      "weak",
      weakPages.length,
      "textLen",
      text.length,
      "pishgiri",
      (text.match(/پیشگیری/g) || []).length,
      "has10541000",
      text.includes("10,541,000"),
    );
  }

  await writeFile(STORE, JSON.stringify(store, null, 2), "utf8");
  console.log("wrote", STORE);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
