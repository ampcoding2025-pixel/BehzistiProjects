export type IcfFaqItem = {
  id: string;
  code: string;
  title: string;
  /** Question shown / sent to chat */
  question: string;
  /** Gold answer for quality gap assessment */
  expectedAnswer: string;
  kind: "code-to-title" | "title-to-code";
  uploadId: string;
  /** Source badge label (e.g. دیده‌بان, ICF) */
  uploadTitle?: string;
};

const CODE_LINE = /^([a-z]\d[\w]*)\s*[—–\-:]\s*(.+)$/i;

function normalizeFa(text: string): string {
  return text
    .replace(/[ي]/g, "ی")
    .replace(/[ك]/g, "ک")
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[^\u0600-\u06FFa-zA-Z0-9\s]/g, " ")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function tokenize(text: string): string[] {
  return normalizeFa(text)
    .split(/\s+/)
    .filter((t) => t.length > 1);
}

/** Parse `code — title` lines from ICF upload text. */
export function parseIcfCodePairs(
  text: string,
): Array<{ code: string; title: string }> {
  const pairs: Array<{ code: string; title: string }> = [];
  const seen = new Set<string>();
  for (const raw of text.split(/\n+/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = line.match(CODE_LINE);
    if (!m) continue;
    const code = m[1].toLowerCase();
    const title = m[2].replace(/\s+/g, " ").trim();
    if (!title || title.length < 3) continue;
    if (seen.has(code)) continue;
    seen.add(code);
    pairs.push({ code, title });
  }
  return pairs;
}

export function buildIcfFaqFromPairs(
  pairs: Array<{ code: string; title: string }>,
  uploadId: string,
  limit = 24,
): IcfFaqItem[] {
  const ranked = [...pairs].sort((a, b) => {
    const score = (p: { code: string }) => {
      const len = p.code.length;
      if (len >= 4 && len <= 6) return 0;
      if (len === 3) return 1;
      return 2;
    };
    return score(a) - score(b) || a.code.localeCompare(b.code);
  });

  const pick = ranked.slice(0, Math.max(limit, 8));
  const out: IcfFaqItem[] = [];

  for (const p of pick) {
    out.push({
      id: `icf-c2t-${p.code}`,
      code: p.code,
      title: p.title,
      kind: "code-to-title",
      uploadId,
      question: `در طبقه‌بندی ICF، کد ${p.code.toUpperCase()} به چه معناست؟`,
      expectedAnswer: `${p.code.toUpperCase()} — ${p.title}`,
    });
  }

  for (const p of pick.slice(0, Math.min(8, pick.length))) {
    out.push({
      id: `icf-t2c-${p.code}`,
      code: p.code,
      title: p.title,
      kind: "title-to-code",
      uploadId,
      question: `کد ICF مربوط به «${p.title}» چیست؟`,
      expectedAnswer: `${p.code.toUpperCase()} — ${p.title}`,
    });
  }

  return out.slice(0, limit);
}

export type AnswerGap = {
  overlap: number;
  missingTokens: string[];
  matchedTokens: string[];
  codeHit: boolean;
  titleHit: boolean;
  summary: string;
};

/** Compare gold ICF answer vs model output for Playground quality assessment. */
export function assessAnswerGap(
  expectedAnswer: string,
  modelAnswer: string,
  code?: string,
  title?: string,
): AnswerGap {
  const expectedTokens = tokenize(expectedAnswer);
  const modelNorm = normalizeFa(modelAnswer);
  const modelTokens = new Set(tokenize(modelAnswer));

  const matched = expectedTokens.filter(
    (t) => modelTokens.has(t) || modelNorm.includes(t),
  );
  const missing = expectedTokens.filter(
    (t) => !modelTokens.has(t) && !modelNorm.includes(t),
  );
  const overlap =
    expectedTokens.length === 0 ? 0 : matched.length / expectedTokens.length;

  const codeHit = Boolean(
    code &&
      (modelNorm.includes(normalizeFa(code)) ||
        modelAnswer.toLowerCase().includes(code.toLowerCase())),
  );
  const titleHit = Boolean(
    title &&
      tokenize(title)
        .filter((t) => t.length > 2)
        .some((t) => modelNorm.includes(t)),
  );

  let summary = "weak";
  if (codeHit && (titleHit || overlap >= 0.45)) summary = "strong";
  else if (codeHit || titleHit || overlap >= 0.3) summary = "partial";

  return {
    overlap: Number(overlap.toFixed(3)),
    missingTokens: missing.slice(0, 12),
    matchedTokens: matched.slice(0, 12),
    codeHit,
    titleHit,
    summary,
  };
}
