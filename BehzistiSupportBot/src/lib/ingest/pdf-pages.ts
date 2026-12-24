import { readFile } from "fs/promises";
import path from "path";
import { runtimeDir } from "@/lib/persist/atomic";
import { isBrokenPersianLine } from "@/lib/ingest/persian-text-quality";

const FILES_DIR = path.join(runtimeDir(), "knowledge-files");

export type OcrLineBox = {
  text: string;
  broken: boolean;
  /** Pixel bbox on the OCR screenshot (same aspect as page preview). */
  bbox: { x0: number; y0: number; x1: number; y1: number };
};

export async function readStoredPdfBuffer(
  storedFileName: string,
): Promise<Buffer> {
  const safe = path.basename(storedFileName);
  return readFile(path.join(FILES_DIR, safe));
}

function cleanPageText(raw: string, page: number): string {
  return String(raw || "")
    .replace(/\u0000/g, "")
    .replace(new RegExp(`\\n--\\s*${page}\\s+of\\s+\\d+\\s*--\\n?`, "i"), "")
    .replace(/\n--\s*\d+\s+of\s+\d+\s*--\n?/gi, "")
    .trim();
}

function pngBufferToDataUrl(data: Uint8Array | Buffer | undefined): string {
  if (!data?.length) return "";
  return `data:image/png;base64,${Buffer.from(data).toString("base64")}`;
}

function pngSize(buf: Buffer): { width: number; height: number } {
  if (buf.length < 24) return { width: 0, height: 0 };
  // PNG IHDR width/height at bytes 16..23
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

export async function getPdfPagePreview(opts: {
  buffer: Buffer;
  page: number;
  scale?: number;
}): Promise<{
  page: number;
  totalPages: number;
  imageDataUrl: string;
  nativeText: string;
}> {
  const page = Math.max(1, Math.floor(opts.page));
  const { PDFParse } = await import("pdf-parse");
  // pdf-parse cannot run getText + getScreenshot in parallel on one instance
  const textParser = new PDFParse({ data: new Uint8Array(opts.buffer) });
  let nativeText = "";
  let totalPages = 1;
  try {
    const textResult = await textParser.getText({ first: page, last: page });
    nativeText = cleanPageText(String(textResult?.text || ""), page);
  } finally {
    await textParser.destroy().catch(() => undefined);
  }

  const shotParser = new PDFParse({ data: new Uint8Array(opts.buffer) });
  try {
    const shot = await shotParser.getScreenshot({
      imageBuffer: true,
      imageDataUrl: true,
      scale: opts.scale ?? 1.35,
      first: page,
      last: page,
    });
    totalPages = shot.total || 1;
    if (page > totalPages) {
      throw new Error(`PAGE_OUT_OF_RANGE:${page}/${totalPages}`);
    }
    const pageShot = shot.pages?.[0];
    const imageDataUrl =
      pageShot?.dataUrl ||
      pngBufferToDataUrl(pageShot?.data) ||
      "";
    return { page, totalPages, imageDataUrl, nativeText };
  } finally {
    await shotParser.destroy().catch(() => undefined);
  }
}

export async function ocrPdfPage(opts: {
  buffer: Buffer;
  page: number;
  scale?: number;
}): Promise<{
  page: number;
  totalPages: number;
  correctedText: string;
  imageWidth: number;
  imageHeight: number;
  lines: OcrLineBox[];
}> {
  const page = Math.max(1, Math.floor(opts.page));
  // Match preview scale so bbox % overlays align on the page image
  const scale = opts.scale ?? 1.35;
  const { PDFParse } = await import("pdf-parse");
  const { createWorker } = await import("tesseract.js");
  const parser = new PDFParse({ data: new Uint8Array(opts.buffer) });
  const worker = await createWorker(["fas", "eng"]);
  try {
    const shot = await parser.getScreenshot({
      imageBuffer: true,
      imageDataUrl: false,
      scale,
      first: page,
      last: page,
    });
    const totalPages = shot.total || 1;
    if (page > totalPages) {
      throw new Error(`PAGE_OUT_OF_RANGE:${page}/${totalPages}`);
    }
    const png = shot.pages?.[0]?.data;
    if (!png?.length) {
      return {
        page,
        totalPages,
        correctedText: "",
        imageWidth: 0,
        imageHeight: 0,
        lines: [],
      };
    }
    const pngBuf = Buffer.from(png);
    const { width: imageWidth, height: imageHeight } = pngSize(pngBuf);
    const { data } = await worker.recognize(pngBuf);
    const lines: OcrLineBox[] = [];
    for (const block of data.blocks || []) {
      for (const paragraph of block.paragraphs || []) {
        for (const line of paragraph.lines || []) {
          const lineText = String(line.text || "").replace(/\s+/g, " ").trim();
          if (!lineText) continue;
          lines.push({
            text: lineText,
            broken: isBrokenPersianLine(lineText),
            bbox: {
              x0: line.bbox.x0,
              y0: line.bbox.y0,
              x1: line.bbox.x1,
              y1: line.bbox.y1,
            },
          });
        }
      }
    }
    return {
      page,
      totalPages,
      correctedText: (data.text || "").trim(),
      imageWidth,
      imageHeight,
      lines,
    };
  } finally {
    await worker.terminate().catch(() => undefined);
    await parser.destroy().catch(() => undefined);
  }
}

/** Rebuild document text from per-page approved corrections (sorted). */
export function joinPageCorrections(
  pageCorrections: Record<string, string>,
): string {
  const pages = Object.keys(pageCorrections)
    .map((k) => Number(k))
    .filter((n) => Number.isFinite(n) && n > 0)
    .sort((a, b) => a - b);
  return pages
    .map((p) => {
      const body = (pageCorrections[String(p)] || "").trim();
      if (!body) return "";
      return `--- صفحه ${p} ---\n${body}`;
    })
    .filter(Boolean)
    .join("\n\n");
}
