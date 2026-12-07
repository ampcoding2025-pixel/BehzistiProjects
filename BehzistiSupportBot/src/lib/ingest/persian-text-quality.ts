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

/** Line-level heuristic for reversed / mangled Persian PDF lines. */
export function isBrokenPersianLine(line: string): boolean {
  const t = line.trim();
  if (t.length < 8) return false;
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

  const persianChars = cleaned.match(/[\u0600-\u06FF]/g) || [];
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
