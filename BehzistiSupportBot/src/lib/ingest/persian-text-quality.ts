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

/**
 * ChatGPT-style PDF text cleanup:
 * presentation-form glyphs (ﻣﻮﺍﻓﻘﺘﻨﺎﻣﻪ) become normal Persian (موافقتنامه).
 */
export function normalizePdfText(text: string): string {
  return stripPdfPageMarkers(String(text || ""))
    .normalize("NFKC")
    .replace(/\u064A/g, "\u06CC")
    .replace(/\u0643/g, "\u06A9")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Arabic Presentation Forms — common when PDF encodes reversed/glyph-shaped Persian. */
const ARABIC_PRESENTATION =
  /[\uFB50-\uFDFF\uFE70-\uFEFF]/g;

export function countArabicPresentationForms(text: string): number {
  return (text.match(ARABIC_PRESENTATION) || []).length;
}

/** Reversed / glyph-broken Persian tokens that survive a simple visual read. */
const REVERSED_PERSIAN =
  /تنمعاو|یخشنب|یخشنبت|نامزاس|بیشهزی|تمالس|معلوالن|سالمتطبقه|بندی\s*کنگره|بندی\s*دیویی|رفتد|یعماجتا|ریشگیپی|تلیومعل|قتلفی/;

const COMMON_PERSIAN = [
  "دستورالعمل",
  "سازمان",
  "بهزیستی",
  "ماده",
  "خدمات",
  "معلولیت",
  "سالمندان",
  "مقدمه",
  "توانبخشی",
  "توانمندی",
  "پیشگیری",
  "اجتماعی",
  "کشور",
  "برنامه",
  "اجرای",
  "افراد",
  "دارای",
];

function reverseToken(token: string): string {
  return [...token].reverse().join("");
}

/** Higher is more readable Persian. Reversed PDF lines score near zero or negative. */
export function pdfTextReadabilityScore(text: string): number {
  const cleaned = normalizePdfText(text);
  if (!cleaned) return 0;
  let score = 0;
  for (const word of COMMON_PERSIAN) {
    if (cleaned.includes(word)) score += 3;
    if (cleaned.includes(reverseToken(word))) score -= 4;
  }
  if (REVERSED_PERSIAN.test(cleaned)) score -= 8;
  const letters = (cleaned.match(/[\u0600-\u06FF]/g) || []).length;
  score += Math.min(8, Math.floor(letters / 120));
  return score;
}

function reversedCommonWordHits(text: string): number {
  const words = normalizePdfText(text).split(/\s+/);
  let hits = 0;
  for (const word of words) {
    if (word.length < 4) continue;
    const reversed = reverseToken(word);
    if (COMMON_PERSIAN.includes(reversed) && !COMMON_PERSIAN.includes(word)) {
      hits += 1;
    }
  }
  return hits;
}

function doubledLetterRatio(text: string): number {
  const letters = text.match(/[\u0600-\u06FF]/g) || [];
  if (letters.length < 40) return 0;
  const doubles = text.match(/([\u0600-\u06FF])\1/g) || [];
  return doubles.length / letters.length;
}

/** Line-level heuristic for reversed / mangled Persian PDF lines. */
export function isBrokenPersianLine(line: string): boolean {
  const t = normalizePdfText(line);
  if (t.length < 8) return false;
  const pres = countArabicPresentationForms(t);
  if (pres >= 4) return true;
  if (REVERSED_PERSIAN.test(t)) return true;
  if (doubledLetterRatio(t) >= 0.12) return true;
  if (/[\u0600-\u06FF]{3,}ـ{2,}[\u0600-\u06FF]{2,}/.test(t)) return true;
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(t)) return true;
  return false;
}

export function isBrokenPersianPdfText(text: string): boolean {
  const cleaned = normalizePdfText(text);
  if (!cleaned) return true;
  if (cleaned.length < 24) return true;

  const control =
    (cleaned.match(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g) || []).length;
  if (control >= 8) return true;

  // Remaining presentation forms after NFKC still mean a broken text layer.
  const presentation = countArabicPresentationForms(cleaned);
  const persianChars = cleaned.match(/[\u0600-\u06FF]/g) || [];
  if (presentation >= 40) return true;
  if (
    presentation >= 12 &&
    presentation >= Math.max(24, persianChars.length * 0.35)
  ) {
    return true;
  }

  if (REVERSED_PERSIAN.test(cleaned)) return true;
  if (reversedCommonWordHits(cleaned) >= 2) return true;
  if (
    persianChars.length >= 40 &&
    pdfTextReadabilityScore(cleaned) < 3 &&
    reversedCommonWordHits(cleaned) >= 1
  ) {
    return true;
  }
  if (doubledLetterRatio(cleaned) >= 0.07) return true;

  // Font-encoded headers (d»Ô…) usually travel with reversed table text.
  const latin1 = (cleaned.match(/[\u0080-\u024F]/g) || []).length;
  if (latin1 >= 12) return true;
  if (latin1 >= 6 && pdfTextReadabilityScore(cleaned) < 12) return true;

  // Reversed presentation layers insert extra ه glyphs (گههالق / مههردی).
  if (persianChars.length >= 80) {
    const heh = (cleaned.match(/ه/g) || []).length;
    const hehDoubles = (cleaned.match(/هه/g) || []).length;
    if (heh / persianChars.length >= 0.11) return true;
    if (hehDoubles / persianChars.length >= 0.025) return true;
  }

  const tatweel = (cleaned.match(/ـ/g) || []).length;
  if (persianChars.length >= 40 && tatweel / persianChars.length >= 0.04) {
    return true;
  }

  const symbolGlyphs = (cleaned.match(/[\uE000-\uF8FF]/g) || []).length;
  if (cleaned.length > 80 && persianChars.length < 40 && symbolGlyphs >= 20) {
    return true;
  }

  if (persianChars.length < 24) {
    const digits = (cleaned.match(/\d/g) || []).length;
    return digits < 8 && cleaned.length > 80;
  }

  const lines = cleaned
    .split(/\n+/)
    .map((l) => l.trim())
    .filter((l) => l.length > 12);
  let brokenLines = 0;
  for (const line of lines.slice(0, 80)) {
    if (isBrokenPersianLine(line)) brokenLines += 1;
  }
  return brokenLines >= 6;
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
  const segs = segmentPersianText(normalizePdfText(n)).filter((s) => s.text.trim().length > 8);
  const brokenPct = segs.length
    ? (segs.filter((s) => s.broken).length / segs.length) * 100
    : o
      ? 100
      : 0;
  const lenDelta =
    Math.abs(n.length - o.length) / Math.max(n.length, o.length, 1);
  return Math.round(Math.min(100, brokenPct * 0.7 + lenDelta * 100 * 0.3));
}
