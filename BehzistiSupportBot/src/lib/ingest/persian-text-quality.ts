/**
 * Detect broken Persian PDF text layers (BIDI reversal, bad font encoding).
 * Pure helpers — safe for client + server.
 */

export function stripPdfPageMarkers(text: string): string {
  return text
    .replace(/\u0000/g, "")
    .replace(/\n--\s*\d+\s+of\s+\d+\s*--\n/gi, "\n")
    .trim();
}

/** Arabic Presentation Forms — common when PDF encodes reversed/glyph-shaped Persian. */
const ARABIC_PRESENTATION =
  /[\uFB50-\uFDFF\uFE70-\uFEFF]/g;

export function countArabicPresentationForms(text: string): number {
  return (text.match(ARABIC_PRESENTATION) || []).length;
}

/** Line-level heuristic for reversed / mangled Persian PDF lines. */
export function isBrokenPersianLine(line: string): boolean {
  const t = line.trim();
  if (t.length < 8) return false;
  const pres = countArabicPresentationForms(t);
  if (pres >= 4) return true;
  if (/سالمت|معلوالن|سالمتطبقه/.test(t)) return true;
  if (/بندی.{0,48}طبقه/.test(t)) return true;
  if (/بندی\s*(کنگره|دیویی)/.test(t)) return true;
  if (/^[\s\u0600-\u06FF،,]*\)/.test(t) || /\([\s\u0600-\u06FF،,]*$/.test(t)) {
    return true;
  }
  if (/[\u0600-\u06FF]{22,}/.test(t)) return true;
  if (/[\u0600-\u06FF]{3,}ـ{2,}[\u0600-\u06FF]{2,}/.test(t)) return true;
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(t)) return true;
  return false;
}

export function isBrokenPersianPdfText(text: string): boolean {
  const cleaned = stripPdfPageMarkers(text);
  if (!cleaned) return true;
  if (cleaned.length < 40) return true;

  const control =
    (cleaned.match(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g) || []).length;
  if (control >= 8) return true;

  // PDF glyph encoding (presentation forms) — e.g. «گﺮوه» instead of «گروه»
  const presentation = countArabicPresentationForms(cleaned);
  const persianChars = cleaned.match(/[\u0600-\u06FF]/g) || [];
  if (presentation >= 40) return true;
  if (
    presentation >= 12 &&
    presentation >= Math.max(24, persianChars.length * 0.35)
  ) {
    return true;
  }

  if (persianChars.length < 24) {
    return cleaned.length > 120;
  }

  const lines = cleaned
    .split(/\n+/)
    .map((l) => l.trim())
    .filter((l) => l.length > 12);
  let brokenLines = 0;
  for (const line of lines.slice(0, 80)) {
    if (isBrokenPersianLine(line)) brokenLines += 1;
  }

  const mangledDocSignals = [
    /سالمت/,
    /معلوالن/,
    /سالمتطبقه|طبقه\s*$/m,
    /بندی.{0,48}طبقه/,
    /بندی\s*کنگره/,
    /بندی\s*دیویی/,
    /های\s*پزشکی\s*بندی|پزشکی‌?های\s*\(/,
  ];
  let mangledHits = 0;
  for (const re of mangledDocSignals) {
    if (re.test(cleaned)) mangledHits += 1;
  }

  const longGlued = (cleaned.match(/[\u0600-\u06FF]{22,}/g) || []).length;
  return mangledHits >= 1 || brokenLines >= 3 || longGlued >= 3;
}

export type TextSegment = {
  text: string;
  broken: boolean;
  index: number;
};

/** Split text into segments and flag broken Persian lines. */
export function segmentPersianText(text: string): TextSegment[] {
  const lines = stripPdfPageMarkers(text).split(/\n/);
  return lines.map((line, index) => ({
    text: line,
    broken: isBrokenPersianLine(line),
    index,
  }));
}

/**
 * Estimate OCR mismatch % vs native PDF text (broken-line ratio + length delta).
 * 0 = aligned; 100 = fully OCR / heavily broken native layer.
 */
export function computeOcrMismatchPercent(
  native: string,
  ocrText: string,
): number {
  const n = stripPdfPageMarkers(native || "");
  const o = stripPdfPageMarkers(ocrText || "");
  if (!n && o) return 100;
  if (!n && !o) return 0;
  const segs = segmentPersianText(n).filter((s) => s.text.trim().length > 8);
  const brokenPct = segs.length
    ? (segs.filter((s) => s.broken).length / segs.length) * 100
    : o
      ? 100
      : 0;
  const lenDelta =
    Math.abs(n.length - o.length) / Math.max(n.length, o.length, 1);
  return Math.round(Math.min(100, brokenPct * 0.7 + lenDelta * 100 * 0.3));
}
