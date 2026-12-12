/**
 * Detect Armaghan case intents: sample case, lookup by id, follow-up about active case.
 */

export type ArmaghanCaseIntent = {
  wantsSample: boolean;
  /** Prefer a still-open case (Key3 empty = bank not done). */
  wantsOpen: boolean;
  /** Prefer random among matching cases (not just latest). */
  wantsRandom: boolean;
  wantsLookup: boolean;
  followUpAboutCase: boolean;
  /** Investigate a person dossier by کد ملی / random NID. */
  wantsPersonInvestigate: boolean;
  /** Explicit national id if present in the message. */
  nationalId: string | null;
  txnId: number | null;
  confidence: number;
};

function normalize(text: string): string {
  return text
    .replace(/[ي]/g, "ی")
    .replace(/[ك]/g, "ک")
    .replace(/[\u200c\u200d]/g, "")
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function extractArmaghanTxnId(text: string): number | null {
  const n = normalize(text);
  const patterns = [
    /(?:ارمغان|armaghan|تراکنش|transaction)\s*(?:شماره|id|#)?\s*[:=]?\s*(\d{4,12})/i,
    /(?:txn|transaction)\s*[#:]?\s*(\d{4,12})/i,
    /#\s*(\d{5,12})\b/,
  ];
  for (const re of patterns) {
    const m = n.match(re);
    if (m?.[1]) {
      const id = Number(m[1]);
      if (Number.isFinite(id) && id > 0) return id;
    }
  }
  if (/^\d{5,12}$/.test(n)) {
    const id = Number(n);
    if (id > 0) return id;
  }
  return null;
}

/** Extract Iranian national id (کد ملی) from free text. */
export function extractNationalId(text: string): string | null {
  const n = normalize(text);
  const labeled = n.match(
    /(?:کد\s*ملی|کدملی|national\s*id|national\s*code|nid|code\s*melli)\s*[:=]?\s*(\d{8,12})/i,
  );
  if (labeled?.[1]) return labeled[1];
  // Bare 10-digit NID when message is mostly the number
  if (/^\d{10}$/.test(n)) return n;
  const ten = n.match(/(?<!\d)(\d{10})(?!\d)/);
  if (
    ten?.[1] &&
    /(کد\s*ملی|کدملی|national|nid|شخص|فرد|مددجو|پرونده)/.test(n)
  ) {
    return ten[1];
  }
  return null;
}

export function detectArmaghanCaseIntent(
  text: string,
  opts?: { hasActiveCase?: boolean },
): ArmaghanCaseIntent {
  const q = normalize(text);
  const nationalId = extractNationalId(text);
  const mentionsPerson =
    /(کد\s*ملی|کدملی|national\s*id|nid|code\s*melli|مددجو|شخص|فرد)/.test(q);
  const wantsInvestigate =
    /(تحقیق|بررسی|خلاصه|داستان|روایت|تاریخچه|چه اتفاقی|سرگذشت|dossier|investigate|investigation|summary|story|history|timeline|پرونده فرد|مدارک)/.test(
      q,
    );
  const mentionsArmaghan = /(ارمغان|armaghan|mostamary|مستمری|پرداخت یارانه|makeover)/.test(
    q,
  );
  const wantsRandom =
    /(تصادفی|رندوم|random|شانسی|یکی از|انتخاب کن|انخاب کن)/.test(q);
  const wantsOpen =
    /(باز|باز است|بازه|باز باشه|هنوز باز|open|not closed|incomplete|ناتمام|تمام نشده|بانک نشده|لیست نشده)/.test(
      q,
    );

  const wantsPersonInvestigate =
    Boolean(nationalId) ||
    (mentionsPerson &&
      (wantsInvestigate || wantsRandom) &&
      (mentionsArmaghan || wantsInvestigate || wantsRandom));

  // Avoid treating a bare NID as MakeOver txn id.
  const txnId = wantsPersonInvestigate ? null : extractArmaghanTxnId(text);

  const wantsSample =
    !wantsPersonInvestigate &&
    mentionsArmaghan &&
    (wantsRandom ||
      wantsOpen ||
      /(نمونه|واقعی|یک پرونده|یک تراکنش|یک درخواست|example|sample|real case|give me a case|پرونده بده|تراکنش بده|درخواست بده)/.test(
        q,
      ));

  const wantsLookup =
    Boolean(txnId) &&
    (mentionsArmaghan ||
      /(تراکنش|پرونده|وضعیت|مرحله|transaction|case)/.test(q));

  const followUpAboutCase =
    Boolean(opts?.hasActiveCase) &&
    !wantsSample &&
    !wantsPersonInvestigate &&
    (/(این پرونده|همین پرونده|این تراکنش|همین تراکنش|this case|this transaction|وضعیتش|مرحله‌اش|چند نفر|تعداد افراد|یارانه|چقدر|key2|key3|افراد|مرحله|وضعیت)/.test(
      q,
    ) ||
      (mentionsArmaghan &&
        /(وضعیت|مرحله|افراد|شرح|عنوان|تاریخ|یارانه)/.test(q)));

  let confidence = 0;
  if (wantsPersonInvestigate) confidence += 5;
  if (wantsSample) confidence += 4;
  if (wantsOpen) confidence += 1;
  if (wantsRandom) confidence += 1;
  if (wantsLookup) confidence += 3;
  if (followUpAboutCase) confidence += 2;
  if (mentionsArmaghan) confidence += 1;

  return {
    wantsSample,
    wantsOpen,
    wantsRandom,
    wantsLookup,
    followUpAboutCase,
    wantsPersonInvestigate,
    nationalId,
    txnId,
    confidence,
  };
}
