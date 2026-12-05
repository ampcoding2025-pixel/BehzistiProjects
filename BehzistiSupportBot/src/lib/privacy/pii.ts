/**
 * Lightweight PII minimization for persisted text (traces, logs, excerpts).
 * Not a substitute for a full DLP review — covers common Iranian patterns.
 */

const NATIONAL_CODE = /\b(?:\d{3}-?\d{6}-?\d|\d{10})\b/g;
const PHONE =
  /(?:\+98|0098|0)?[\s-]*9\d{2}[\s-]?\d{3}[\s-]?\d{4}\b|\b0\d{2,3}[\s-]?\d{7,8}\b/g;
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const CARD_LIKE = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g;

export type RedactionStats = {
  nationalCodes: number;
  phones: number;
  emails: number;
  cards: number;
};

export function redactPii(
  text: string,
  opts?: { maxLen?: number },
): { text: string; stats: RedactionStats } {
  const stats: RedactionStats = {
    nationalCodes: 0,
    phones: 0,
    emails: 0,
    cards: 0,
  };
  if (!text) return { text: "", stats };

  let out = text;
  out = out.replace(EMAIL, () => {
    stats.emails += 1;
    return "[EMAIL]";
  });
  out = out.replace(PHONE, () => {
    stats.phones += 1;
    return "[PHONE]";
  });
  out = out.replace(CARD_LIKE, () => {
    stats.cards += 1;
    return "[CARD]";
  });
  out = out.replace(NATIONAL_CODE, (m) => {
    // Avoid wiping short numeric IDs that are not 10-digit codes
    const digits = m.replace(/\D/g, "");
    if (digits.length !== 10) return m;
    stats.nationalCodes += 1;
    return "[NATIONAL_ID]";
  });

  const maxLen = opts?.maxLen;
  if (typeof maxLen === "number" && maxLen > 0 && out.length > maxLen) {
    out = `${out.slice(0, maxLen)}…`;
  }
  return { text: out, stats };
}

export function fingerprintText(text: string): string {
  // Short non-reversible preview for ops without storing full content
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) return "";
  const head = cleaned.slice(0, 24);
  return `${head}${cleaned.length > 24 ? "…" : ""} (${cleaned.length}c)`;
}
