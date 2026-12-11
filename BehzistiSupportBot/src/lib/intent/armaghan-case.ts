/**
 * Detect Armaghan case intents: sample case, lookup by id, follow-up about active case.
 */

export type ArmaghanCaseIntent = {
  wantsSample: boolean;
  wantsLookup: boolean;
  followUpAboutCase: boolean;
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

export function detectArmaghanCaseIntent(
  text: string,
  opts?: { hasActiveCase?: boolean },
): ArmaghanCaseIntent {
  const q = normalize(text);
  const txnId = extractArmaghanTxnId(text);
  const mentionsArmaghan = /(ارمغان|armaghan|mostamary|مستمری|پرداخت یارانه)/.test(
    q,
  );
  const wantsSample =
    mentionsArmaghan &&
    /(نمونه|واقعی|یک پرونده|یک تراکنش|example|sample|real case|give me a case|پرونده بده|تراکنش بده)/.test(
      q,
    );

  const wantsLookup =
    Boolean(txnId) &&
    (mentionsArmaghan ||
      /(تراکنش|پرونده|وضعیت|مرحله|transaction|case)/.test(q));

  const followUpAboutCase =
    Boolean(opts?.hasActiveCase) &&
    !wantsSample &&
    (/(این پرونده|همین پرونده|این تراکنش|همین تراکنش|this case|this transaction|وضعیتش|مرحله‌اش|چند نفر|تعداد افراد|یارانه|key2|key3)/.test(
      q,
    ) ||
      (mentionsArmaghan &&
        /(وضعیت|مرحله|افراد|شرح|عنوان|تاریخ)/.test(q)));

  let confidence = 0;
  if (wantsSample) confidence += 4;
  if (wantsLookup) confidence += 3;
  if (followUpAboutCase) confidence += 2;
  if (mentionsArmaghan) confidence += 1;

  return {
    wantsSample,
    wantsLookup,
    followUpAboutCase,
    txnId,
    confidence,
  };
}
