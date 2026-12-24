import type { RetrievedChunk } from "./types";

function normalize(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[ي]/g, "ی")
    .replace(/[ك]/g, "ک")
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/\s+/g, " ")
    .trim();
}

const QUERY_STOP = new Set([
  "مجموع",
  "جمع",
  "کل",
  "اعتبار",
  "اعتبارات",
  "فعالیت",
  "حوزه",
  "برنامه",
  "سال",
  "چقدر",
  "چیست",
  "مقدار",
  "مبلغ",
  "بودجه",
  "برای",
  "است",
]);

function distinctiveTokens(query: string): string[] {
  return normalize(query)
    .replace(/[^\u0600-\u06FFa-zA-Z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 2 && !QUERY_STOP.has(t));
}

function splitPages(text: string): Array<{ page: number; text: string }> {
  const parts = text.split(/(?=--- صفحه \d+ ---)/);
  const pages: Array<{ page: number; text: string }> = [];
  for (const part of parts) {
    const m = part.match(/--- صفحه (\d+) ---/);
    if (!m) continue;
    pages.push({ page: Number(m[1]), text: part });
  }
  return pages;
}

function isSummaryBudgetPage(text: string): boolean {
  const head = text.slice(0, 500);
  if (/فرم شماره\s*\)?2-2\)?/.test(head) || /خروجی و اهداف کمی/.test(head)) {
    return false;
  }
  return (
    /فرم شماره\s*1/.test(head) ||
    /فرم شماره\s*2\s*-/.test(head) ||
    /فرم شماره\s*\)?2-1\)?/.test(head) ||
    /بر حسب زیر برنامه/.test(head)
  );
}

function rowSliceBefore(body: string, idx: number): string {
  const before = body.slice(Math.max(0, idx - 260), idx);
  const codes = [...before.matchAll(/\b0\d{3}\b/g)];
  const last = codes[codes.length - 1];
  return last ? before.slice((last.index || 0) + last[0].length) : before;
}

function pickRowTotal(window: string): string | null {
  const amounts = window.match(/\d{1,3}(?:,\d{3})+/g) || [];
  if (!amounts.length) return null;
  const freq = new Map<string, number>();
  for (const amount of amounts) freq.set(amount, (freq.get(amount) || 0) + 1);
  const repeated = [...freq.entries()].filter(([, n]) => n >= 2);
  const pool = repeated.length ? repeated : [...freq.entries()];
  pool.sort((a, b) => Number(b[0].replace(/,/g, "")) - Number(a[0].replace(/,/g, "")));
  return pool[0]?.[0] || null;
}

export type UploadTableFact = {
  docId: string;
  title: string;
  page: number;
  label: string;
  code?: string;
  amount: string;
};

/**
 * Pull program-level totals out of uploaded budget tables so a small local
 * model does not have to reconstruct reversed PDF columns.
 */
export function extractUploadTableFacts(
  query: string,
  chunks: RetrievedChunk[],
): UploadTableFact[] {
  const q = normalize(query);
  if (!/(مجموع|جمع|اعتبار|مبلغ|بودجه)/.test(q)) return [];
  const tokens = distinctiveTokens(query);
  if (!tokens.length) return [];

  const seenDocs = new Set<string>();
  const facts: UploadTableFact[] = [];

  for (const chunk of chunks) {
    if (chunk.doc.meta?.origin !== "upload") continue;
    if (seenDocs.has(chunk.doc.id)) continue;
    seenDocs.add(chunk.doc.id);
    const pages = splitPages(chunk.doc.text || "");
    if (!pages.length) continue;

    for (const page of pages) {
      const body = normalize(page.text);
      if (!tokens.some((token) => body.includes(token))) continue;
      if (!isSummaryBudgetPage(page.text)) continue;

      for (const token of tokens) {
        let from = 0;
        while (from < body.length) {
          const idx = body.indexOf(token, from);
          if (idx < 0) break;
          const window = `${rowSliceBefore(body, idx)} ${body.slice(idx, idx + 48)}`;
          const amount = pickRowTotal(window);
          const code = (body.slice(idx, idx + 64).match(/\b\d{4}\b/) || [])[0];
          if (amount) {
            const label = body.slice(idx, idx + 48).trim();
            facts.push({
              docId: chunk.doc.id,
              title: chunk.doc.title,
              page: page.page,
              label,
              code,
              amount,
            });
            break;
          }
          from = idx + token.length;
        }
      }
    }
  }

  return facts;
}

export function summarizeUploadTableHits(
  query: string,
  chunks: RetrievedChunk[],
): string {
  const facts = extractUploadTableFacts(query, chunks);
  if (!facts.length) return "";
  const lines = facts.map(
    (fact) =>
      `- ${fact.title} · صفحه ${fact.page}: «${fact.label}»${fact.code ? ` کد ${fact.code}` : ""} → ${fact.amount} میلیون ریال`,
  );
  return [
    "خلاصه ساخت‌یافته جدول (برای سؤال‌های عددی همین عدد ردیف برنامه را نقل کن، نه مبلغ یک فعالیت زیرمجموعه):",
    ...Array.from(new Set(lines)).slice(0, 6),
    "واحد مبالغ موافقتنامه: میلیون ریال.",
  ].join("\n");
}

/** Direct answer when uploaded budget tables yield one agreed program total. */
export function answerFromUploadTableFacts(
  query: string,
  chunks: RetrievedChunk[],
): string | null {
  const facts = extractUploadTableFacts(query, chunks);
  if (!facts.length) return null;
  const amounts = Array.from(new Set(facts.map((fact) => fact.amount)));
  if (amounts.length !== 1) return null;
  const amount = amounts[0];
  const label = facts[0].label.replace(/\s+\d{4}.*$/, "").trim() || facts[0].label;
  const code = facts.find((fact) => fact.code)?.code;
  const pages = Array.from(new Set(facts.map((fact) => fact.page))).join(" و ");
  return [
    `مجموع اعتبار «${label}»${code ? ` با کد ${code}` : ""} برابر ${amount} میلیون ریال است.`,
    `این عدد از ردیف جمع همان برنامه در موافقتنامه، صفحه ${pages}، خوانده شده است.`,
  ].join("\n");
}
