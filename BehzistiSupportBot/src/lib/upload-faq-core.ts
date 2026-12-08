import {
  buildIcfFaqFromPairs,
  parseIcfCodePairs,
  type IcfFaqItem,
} from "@/lib/icf-faq-core";

export type UploadFaqItem = IcfFaqItem & {
  uploadTitle: string;
  sourceFile?: string;
};

function normalizeNewlines(text: string): string {
  return text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
}

/** Explicit سؤال/پاسخ or Q/A blocks inside uploaded files. */
export function extractExplicitQaFaqs(
  text: string,
  meta: { uploadId: string; uploadTitle: string; sourceFile?: string },
  limit = 24,
): UploadFaqItem[] {
  const cleaned = normalizeNewlines(text);
  if (!cleaned) return [];
  const out: UploadFaqItem[] = [];
  const re =
    /(?:^|\n)\s*(?:سؤال|سوال|پرسش|Q|Question)\s*[:：.\-]?\s*(.+?)\s*(?:\n+)\s*(?:پاسخ|ج|A|Answer)\s*[:：.\-]?\s*([\s\S]+?)(?=(?:\n\s*(?:سؤال|سوال|پرسش|Q|Question)\s*[:：.\-])|$)/gi;

  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(cleaned)) && out.length < limit) {
    const question = m[1].replace(/\s+/g, " ").trim();
    const answer = m[2].replace(/\s+/g, " ").trim().slice(0, 1200);
    if (question.length < 6 || answer.length < 6) continue;
    i += 1;
    out.push({
      id: `qa-${meta.uploadId}-${i}`,
      code: "",
      title: question.slice(0, 80),
      question,
      expectedAnswer: answer,
      kind: "code-to-title",
      uploadId: meta.uploadId,
      uploadTitle: meta.uploadTitle,
      sourceFile: meta.sourceFile,
    });
  }
  return out;
}

/**
 * FAQ-shaped docs: first non-empty line = question, following lines = answer.
 * Also works for short published FAQ uploads.
 */
export function extractLineFaq(
  text: string,
  meta: {
    uploadId: string;
    uploadTitle: string;
    sourceFile?: string;
    title?: string;
  },
): UploadFaqItem | null {
  const cleaned = normalizeNewlines(text);
  if (!cleaned) return null;
  const lines = cleaned.split("\n").map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return null;

  // Skip page markers / very short OCR garbage
  const bodyLines = lines.filter((l) => !/^---\s*صفحه/.test(l) && l.length > 3);
  if (!bodyLines.length) return null;

  const question =
    bodyLines[0].length >= 8 && /[؟?]/.test(bodyLines[0])
      ? bodyLines[0]
      : meta.title
        ? `${meta.title} درباره چیست؟`
        : bodyLines[0];
  const expectedAnswer =
    bodyLines.length > 1
      ? bodyLines.slice(1).join("\n").trim().slice(0, 1500)
      : cleaned.slice(0, 1500);
  if (expectedAnswer.length < 20) return null;

  return {
    id: `line-${meta.uploadId}`,
    code: "",
    title: (meta.title || question).slice(0, 80),
    question,
    expectedAnswer,
    kind: "code-to-title",
    uploadId: meta.uploadId,
    uploadTitle: meta.uploadTitle,
    sourceFile: meta.sourceFile,
  };
}

/** Section / paragraph passages → “What does the document say about …?” FAQs. */
export function extractPassageFaqs(
  text: string,
  meta: { uploadId: string; uploadTitle: string; sourceFile?: string; title?: string },
  limit = 12,
): UploadFaqItem[] {
  const cleaned = normalizeNewlines(text);
  if (cleaned.length < 200) return [];

  const paras = cleaned
    .split(/\n{2,}/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter((p) => p.length >= 60 && !/^---\s*صفحه/.test(p));

  const out: UploadFaqItem[] = [];
  let i = 0;
  for (const para of paras) {
    if (out.length >= limit) break;
    // Prefer paragraphs that look like definitions / guidance
    if (!/[:：—–\-]/.test(para) && para.length < 90) continue;
    i += 1;
    const topic = para.slice(0, 70).replace(/[.:。].*$/, "").trim() || meta.title || "سند";
    out.push({
      id: `pass-${meta.uploadId}-${i}`,
      code: "",
      title: topic.slice(0, 80),
      question: `بر اساس سند «${meta.title || meta.uploadTitle}»، ${topic} را توضیح بده.`,
      expectedAnswer: para.slice(0, 1200),
      kind: "code-to-title",
      uploadId: meta.uploadId,
      uploadTitle: meta.uploadTitle,
      sourceFile: meta.sourceFile,
    });
  }
  return out;
}

export function extractIcfFaqs(
  text: string,
  meta: { uploadId: string; uploadTitle: string; sourceFile?: string },
  limit = 24,
): UploadFaqItem[] {
  const pairs = parseIcfCodePairs(text);
  if (pairs.length < 5) return [];
  return buildIcfFaqFromPairs(pairs, meta.uploadId, limit).map((f) => ({
    ...f,
    uploadTitle: meta.uploadTitle,
    sourceFile: meta.sourceFile,
  }));
}

/**
 * Build FAQ candidates from one upload body.
 * Order: explicit Q/A → ICF codes → line FAQ → passage FAQs.
 */
export function extractFaqsFromUploadText(
  text: string,
  meta: {
    uploadId: string;
    uploadTitle: string;
    sourceFile?: string;
    title?: string;
    source?: string;
  },
  limit = 24,
): UploadFaqItem[] {
  const cleaned = normalizeNewlines(text || "");
  if (!cleaned || cleaned.length < 20) return [];

  const explicit = extractExplicitQaFaqs(cleaned, meta, limit);
  if (explicit.length) return explicit.slice(0, limit);

  const icf = extractIcfFaqs(cleaned, meta, limit);
  if (icf.length) return icf.slice(0, limit);

  if (meta.source === "faq" || cleaned.length < 1800) {
    const line = extractLineFaq(cleaned, meta);
    if (line) return [line];
  }

  const passages = extractPassageFaqs(cleaned, meta, limit);
  if (passages.length) return passages.slice(0, limit);

  const line = extractLineFaq(cleaned, meta);
  return line ? [line] : [];
}
