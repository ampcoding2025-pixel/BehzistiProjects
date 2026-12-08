/**
 * Detect "track my request / what step is pending" intents and extract CookieId.
 */

export type RequestStatusIntent = {
  isStatusIntent: boolean;
  cookieId: number | null;
  /** User asked about steps / progress specifically */
  wantsSteps: boolean;
  confidence: number;
};

function normalize(text: string): string {
  return text
    .replace(/[ي]/g, "ی")
    .replace(/[ك]/g, "ک")
    .replace(/[\u200c\u200d]/g, "") // ZWNJ/ZWJ in گردش‌کار etc.
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const STATUS_PHRASES = [
  "وضعیت درخواست",
  "وضعیت پرونده",
  "پیگیری درخواست",
  "پیگیری پرونده",
  "درخواست من",
  "پرونده من",
  "کجا رسید",
  "در چه مرحله",
  "چه مرحله",
  "مرحله درخواست",
  "گام درخواست",
  "steps remaining",
  "request status",
  "track my request",
  "tracking number",
  "شماره پیگیری",
  "شماره درخواست",
  "کد پیگیری",
  "pending request",
  "درخواست در انتظار",
  "درخواست معلقه",
  "معلق",
  "باقی مانده",
  "طی شده",
];

const STEP_PHRASES = [
  "مرحله",
  "گام",
  "step",
  "steps",
  "پیشرفت",
  "progress",
  "باقی",
  "remaining",
  "طی",
  "passed",
  "کجا",
];

/**
 * Extract CookieId / tracking number from free text.
 * Accepts: 123456, c-123456, #123456, شماره 123456
 */
export function extractCookieId(text: string): number | null {
  const n = normalize(text);
  const patterns = [
    /\bc[-\s]?(\d{5,12})\b/i,
    /(?:شماره|کد)\s*(?:پیگیری|درخواست|پرونده)?\s*[:=]?\s*(\d{5,12})/,
    /#\s*(\d{5,12})\b/,
    /(?:cookie\s*id|cookieid)\s*[:=]?\s*(\d{5,12})/i,
    /\b(\d{6,12})\b/,
  ];
  for (const re of patterns) {
    const m = n.match(re);
    if (m?.[1]) {
      const id = Number(m[1]);
      if (Number.isFinite(id) && id > 0) return id;
    }
  }
  // Bare medium id if the whole message is mostly a number
  if (/^\d{5,12}$/.test(n)) {
    const id = Number(n);
    if (id > 0) return id;
  }
  return null;
}

export function detectRequestStatusIntent(text: string): RequestStatusIntent {
  const q = normalize(text);
  const cookieId = extractCookieId(text);

  // Educational / FAQ questions about how Didban workflow works — not live tracking
  const isExplainWorkflow =
    !cookieId &&
    /(چگونه است|چیست|یعنی چه|فرق|what is|how does|how is|difference)/.test(q) &&
    /(گردش\s*کار|workflow|مراحل|cookieflow|دیدهبان|didban|dideban)/.test(q) &&
    !/(درخواست من|پرونده من|my request|کجا رسید|شماره پیگیری\s*\d)/.test(q);

  if (isExplainWorkflow) {
    return {
      isStatusIntent: false,
      cookieId: null,
      wantsSteps: false,
      confidence: 0,
    };
  }

  let score = 0;
  for (const p of STATUS_PHRASES) {
    if (q.includes(normalize(p))) score += p.length >= 10 ? 2 : 1;
  }
  // "وضعیت" + (درخواست|پرونده|پیگیری)
  if (/وضعیت/.test(q) && /(درخواست|پرونده|پیگیری|ticket|request)/.test(q)) {
    score += 3;
  }
  if (/(پیگیری|track)/.test(q) && /(درخواست|پرونده|request)/.test(q)) {
    score += 3;
  }
  if (cookieId && /(وضعیت|مرحله|گام|پیگیری|status|step|track)/.test(q)) {
    score += 3;
  }
  // Personal tracking markers boost score
  if (/(درخواست من|پرونده من|my request|track my)/.test(q)) score += 2;

  const wantsSteps = STEP_PHRASES.some((p) => q.includes(normalize(p)));
  if (wantsSteps && score > 0) score += 1;

  const isStatusIntent = score >= 3 || (cookieId != null && score >= 1);
  return {
    isStatusIntent,
    cookieId,
    wantsSteps: wantsSteps || isStatusIntent,
    confidence: Math.min(1, score / 6),
  };
}
