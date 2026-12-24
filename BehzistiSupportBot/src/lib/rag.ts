import { loadKnowledge } from "./knowledge";
import {
  isRetrievableForAnswers,
  matchesCategories,
  toCitation,
} from "./knowledge-lifecycle";
import {
  cosine,
  embedDocuments,
  embedText,
  getEmbeddingProvider,
} from "./embeddings";
import { enforceUploadAclForRag } from "./knowledge-uploads";
import {
  chunkUploadsOnly,
  getChunkOptions,
  splitIntoChunks,
  splitPdfPageChunks,
} from "./text-chunking";
import type { AnswerCitation, KnowledgeDoc, RetrievedChunk } from "./types";

const STOP = new Set([
  "و",
  "در",
  "به",
  "از",
  "که",
  "را",
  "این",
  "آن",
  "با",
  "برای",
  "یک",
  "یا",
  "هم",
  "تا",
  "می",
  "های",
  "ها",
  "است",
  "بود",
  "شود",
  "کنم",
  "کنید",
  "چگونه",
  "چطور",
  "چیست",
  "آیا",
]);

function normalize(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[ي]/g, "ی")
    .replace(/[ك]/g, "ک")
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[^\u0600-\u06FFa-zA-Z0-9\s]/g, " ")
    .toLowerCase()
    .trim();
}

export function getRagTopK(): number {
  const raw = Number(process.env.RAG_TOP_K || "8");
  if (!Number.isFinite(raw) || raw < 1) return 8;
  return Math.min(12, Math.max(3, Math.floor(raw)));
}

function tokenize(text: string): string[] {
  return normalize(text)
    .split(/\s+/)
    .filter((t) => t.length > 1 && !STOP.has(t));
}

function matchesApp(docAppIds: string[] | undefined, appId?: string): boolean {
  if (!appId) return true;
  const ids = docAppIds?.length ? docAppIds : ["*"];
  return ids.includes("*") || ids.includes(appId);
}

export type RagMode = "lexical" | "hybrid";

export type RetrieveOptions = {
  topK?: number;
  appId?: string;
  /** Category ACL — only docs in these categories (or unrestricted docs) */
  categoryIds?: string[];
  /** When false, include revoked/draft for admin inspection */
  answersOnly?: boolean;
  /** Override RAG_MODE env */
  mode?: RagMode;
  /**
   * Upload share/hierarchy ACL. Without a principal, uploaded files are
   * excluded from the retrieval corpus (static FAQ/circular/law still apply).
   */
  uploadVisibility?: import("@/lib/knowledge-uploads").UploadVisibilityPrincipal | null;
  /** Curated FAQ locale (default fa → ICF_FAQ_FA.json). */
  locale?: string;
};

/** Internal retrieval unit = one traditional text chunk over an ACL-filtered doc. */
type ChunkUnit = {
  unitId: string;
  doc: KnowledgeDoc;
  chunkIndex: number;
  chunkText: string;
};

export function getRagMode(override?: RagMode): RagMode {
  if (override) return override;
  const raw = (process.env.RAG_MODE || "hybrid").trim().toLowerCase();
  return raw === "lexical" ? "lexical" : "hybrid";
}

function isUploadDoc(doc: KnowledgeDoc): boolean {
  return doc.meta?.origin === "upload";
}

/**
 * Expand ACL-filtered docs into traditional RAG chunks.
 * Uploads are always chunked; static corpus stays whole unless long / env overrides.
 */
export function expandDocsToChunkUnits(docs: KnowledgeDoc[]): ChunkUnit[] {
  const { maxChars } = getChunkOptions();
  const uploadsOnly = chunkUploadsOnly();
  const units: ChunkUnit[] = [];

  for (const doc of docs) {
    const shouldChunk =
      isUploadDoc(doc) || !uploadsOnly || (doc.text?.length ?? 0) > maxChars * 2;
    const pieces = shouldChunk
      ? splitPdfPageChunks(doc.text || "") || splitIntoChunks(doc.text || "")
      : doc.text?.trim()
        ? [doc.text.trim()]
        : [];

    if (!pieces.length) continue;

    pieces.forEach((chunkText, chunkIndex) => {
      units.push({
        unitId: `${doc.id}#c${chunkIndex}`,
        doc,
        chunkIndex,
        chunkText,
      });
    });
  }

  return units;
}

function scoreLexicalUnit(unit: ChunkUnit, qTokens: string[]): number {
  const hay = normalize(
    `${unit.doc.title} ${unit.chunkText} ${unit.doc.tags.join(" ")}`,
  );
  let score = 0;
  for (const token of qTokens) {
    if (hay.includes(token)) score += 1;
    if (normalize(unit.doc.title).includes(token)) score += 0.5;
    if (unit.doc.tags.some((t) => normalize(t).includes(token))) score += 0.35;
  }
  if (unit.doc.governance.validity === "available_unvalidated") score *= 0.55;
  return score / Math.sqrt(qTokens.length);
}

function rrfMerge(
  lexical: Array<{ unit: ChunkUnit; score: number }>,
  semantic: Array<{ unit: ChunkUnit; score: number }>,
  k = 60,
): Array<{ unit: ChunkUnit; score: number }> {
  const byId = new Map<
    string,
    {
      unit: ChunkUnit;
      lexRank: number;
      semRank: number;
      lex: number;
      sem: number;
    }
  >();

  lexical.forEach((row, i) => {
    byId.set(row.unit.unitId, {
      unit: row.unit,
      lexRank: i + 1,
      semRank: 9999,
      lex: row.score,
      sem: 0,
    });
  });
  semantic.forEach((row, i) => {
    const prev = byId.get(row.unit.unitId);
    if (prev) {
      prev.semRank = i + 1;
      prev.sem = row.score;
    } else {
      if (row.score < 0.42) return;
      byId.set(row.unit.unitId, {
        unit: row.unit,
        lexRank: 9999,
        semRank: i + 1,
        lex: 0,
        sem: row.score,
      });
    }
  });

  return [...byId.values()]
    .map((row) => {
      if (row.lex < 0.35 && row.sem < 0.5) {
        return { unit: row.unit, score: 0 };
      }
      const rrf = 1 / (k + row.lexRank) + 1 / (k + row.semRank);
      const score = row.lex * 0.85 + row.sem * 0.55 + rrf * 8;
      return { unit: row.unit, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
}

function rerank(
  query: string,
  rows: Array<{ unit: ChunkUnit; score: number }>,
): Array<{ unit: ChunkUnit; score: number }> {
  const qTokens = tokenize(query);
  return rows
    .map((row) => {
      let boost = 0;
      const title = normalize(row.unit.doc.title);
      const body = normalize(row.unit.chunkText);
      for (const t of qTokens) {
        if (title.includes(t)) boost += 0.18;
        if (body.includes(t)) boost += 0.04;
      }
      const asksTotal = /مجموع|جمع|اعتبار|مبلغ|بودجه/.test(normalize(query));
      const head = row.unit.chunkText.slice(0, 500);
      if (
        asksTotal &&
        (/فرم شماره\s*2\s*-/.test(head) ||
          /فرم شماره\s*1/.test(head) ||
          /فرم شماره\s*\)?2-1\)?/.test(head))
      ) {
        boost += 0.9;
      }
      return { unit: row.unit, score: row.score + boost };
    })
    .sort((a, b) => b.score - a.score);
}

async function retrieveLexicalRows(
  units: ChunkUnit[],
  query: string,
): Promise<Array<{ unit: ChunkUnit; score: number }>> {
  const qTokens = tokenize(query);
  if (!qTokens.length) return [];
  return units
    .map((unit) => ({ unit, score: scoreLexicalUnit(unit, qTokens) }))
    .filter((x) => x.score > 0.2)
    .sort((a, b) => b.score - a.score);
}

async function retrieveSemanticRows(
  units: ChunkUnit[],
  query: string,
): Promise<Array<{ unit: ChunkUnit; score: number }>> {
  const provider = getEmbeddingProvider();
  const q = await embedText(query, provider);
  const docVecs = await embedDocuments(
    units.map((u) => ({
      id: u.unitId,
      text: `${u.doc.title}\n${u.doc.tags.join(" ")}\n${u.chunkText}`.slice(0, 4000),
    })),
    provider,
  );
  const byId = new Map(docVecs.map((d) => [d.id, d.vector]));
  return units
    .map((unit) => {
      const v = byId.get(unit.unitId);
      let score = v ? cosine(q.vector, v) : 0;
      if (unit.doc.governance.validity === "available_unvalidated") score *= 0.55;
      return { unit, score };
    })
    .filter((x) => x.score > 0.22)
    .sort((a, b) => b.score - a.score);
}

function toRetrieved(unit: ChunkUnit, score: number): RetrievedChunk {
  return {
    doc: unit.doc,
    score,
    chunkIndex: unit.chunkIndex,
    chunkText: unit.chunkText,
  };
}

/** Passage used for LLM context / answer body. */
export function chunkPassage(chunk: RetrievedChunk): string {
  return (chunk.chunkText || chunk.doc.text || "").trim();
}

/** Normalize for echo / similarity checks. */
export function normalizeForCompare(text: string): string {
  return text
    .replace(/[ي]/g, "ی")
    .replace(/[ك]/g, "ک")
    .replace(/[*_`#>-]/g, " ")
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[^\u0600-\u06FFa-zA-Z0-9\s]/g, " ")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * True when the model (or lexical body) essentially repeated the user question.
 * Common failure: FAQ evidence contains the question line, so claim-gate lets an echo through.
 */
export function isEchoOfQuestion(answer: string, question: string): boolean {
  const a = normalizeForCompare(answer);
  const q = normalizeForCompare(question);
  if (!a || !q || q.length < 8) return false;
  if (a === q) return true;
  // Strip common wrappers then compare
  const stripped = a
    .replace(/^(بر اساس دانش سازمانی منتشرشده|توجه این پاسخ از داده تاریخی[^\n]*)\s*/g, "")
    .replace(/\s*منابع[\s\S]*$/g, "")
    .trim();
  if (stripped === q) return true;
  if (stripped.startsWith(q) && stripped.length <= q.length + 24) return true;
  // High overlap of short answers that mostly restate the question
  if (a.length <= q.length * 1.35 && a.includes(q) && a.length < 220) return true;
  return false;
}

/** Prefer answer lines after سؤال/question headings; never return the bare question. */
export function extractAnswerBody(passage: string, question?: string): string {
  const raw = (passage || "").trim();
  if (!raw) return "";
  const lines = raw
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);

  const answerIdx = lines.findIndex((l) =>
    /^(پاسخ|جواب|answer|response)\s*[:：]/i.test(l),
  );
  if (answerIdx >= 0) {
    const fromLabel = lines
      .slice(answerIdx)
      .join("\n")
      .replace(/^(پاسخ|جواب|answer|response)\s*[:：]\s*/i, "")
      .trim();
    if (fromLabel) return fromLabel;
  }

  // Drop leading "سؤال: ..." line(s)
  let start = 0;
  while (
    start < lines.length &&
    /^(سؤال|سوال|پرسش|question)\s*[:：]/i.test(lines[start])
  ) {
    start += 1;
  }
  if (start > 0 && start < lines.length) {
    return lines.slice(start).join("\n").trim();
  }

  if (lines.length >= 2) {
    const rest = lines.slice(1).join("\n").trim();
    if (question && isEchoOfQuestion(rest, question) && !isEchoOfQuestion(raw, question)) {
      return raw;
    }
    if (rest) return rest;
  }

  return raw;
}

/**
 * Hybrid (default) or lexical retrieval over traditional chunks.
 * Order: load ACL-filtered corpus → chunk → score → topK passages.
 */
export async function retrieve(
  query: string,
  topKOrOpts: number | RetrieveOptions = 3,
  appId?: string,
): Promise<RetrievedChunk[]> {
  const opts: RetrieveOptions =
    typeof topKOrOpts === "number"
      ? { topK: topKOrOpts, appId, answersOnly: true }
      : { answersOnly: true, ...topKOrOpts };

  const topK = opts.topK ?? getRagTopK();
  const mode = getRagMode(opts.mode);
  const aclOn = enforceUploadAclForRag();
  const docs = (
    await loadKnowledge({
      // When ACL test-bypass is on, still pass principal (ignored by loader).
      uploadVisibility: opts.uploadVisibility ?? null,
      locale: opts.locale || "fa",
    })
  ).filter((d) => {
    if (!matchesApp(d.appIds, opts.appId)) return false;
    // Skip category ACL while testing RAG answers without access rules.
    if (aclOn && !matchesCategories(d, opts.categoryIds)) return false;
    if (opts.answersOnly !== false && !isRetrievableForAnswers(d)) return false;
    return true;
  });

  const units = expandDocsToChunkUnits(docs);
  if (!units.length) return [];

  const lexical = await retrieveLexicalRows(units, query);
  if (mode === "lexical") {
    const hits = lexical
      .filter((x) => x.score > 0.35)
      .slice(0, topK)
      .map((x) => toRetrieved(x.unit, x.score));
    return expandBestUploadCoverage(
      expandUploadNeighbors(hits, units, topK),
      units,
      query,
    );
  }

  const semantic = await retrieveSemanticRows(units, query);
  const pool = rrfMerge(lexical.slice(0, 48), semantic.slice(0, 48));
  const ranked = rerank(query, pool);
  const lexScore = new Map(lexical.map((r) => [r.unit.unitId, r.score]));

  const hits = ranked
    .filter(
      (x) => (lexScore.get(x.unit.unitId) ?? 0) > 0.35 || x.score > 0.9,
    )
    .slice(0, topK)
    .map((x) =>
      toRetrieved(
        x.unit,
        lexScore.get(x.unit.unitId) ?? Math.min(x.score, 0.9),
      ),
    );
  return expandBestUploadCoverage(
    expandUploadNeighbors(hits, units, topK),
    units,
    query,
  );
}

/** Keep neighboring upload chunks so table rows and article context stay intact. */
function expandUploadNeighbors(
  hits: RetrievedChunk[],
  units: ChunkUnit[],
  topK: number,
): RetrievedChunk[] {
  if (!hits.length) return hits;
  const byDoc = new Map<string, ChunkUnit[]>();
  for (const unit of units) {
    const list = byDoc.get(unit.doc.id) || [];
    list.push(unit);
    byDoc.set(unit.doc.id, list);
  }
  const seen = new Set(
    hits.map((h) => `${h.doc.id}#${h.chunkIndex ?? 0}`),
  );
  const extra: RetrievedChunk[] = [];
  for (const hit of hits) {
    if (hit.doc.meta?.origin !== "upload") continue;
    const siblings = byDoc.get(hit.doc.id) || [];
    const idx = hit.chunkIndex ?? 0;
    for (const neighborIdx of [idx - 1, idx + 1]) {
      const neighbor = siblings.find((u) => u.chunkIndex === neighborIdx);
      if (!neighbor) continue;
      const key = `${neighbor.doc.id}#${neighbor.chunkIndex}`;
      if (seen.has(key)) continue;
      seen.add(key);
      extra.push(toRetrieved(neighbor, Math.max(0.2, hit.score * 0.82)));
    }
  }
  return [...hits, ...extra].slice(0, Math.max(topK, Math.min(12, topK + 4)));
}

/** Pull every matching chunk from the best uploaded PDF so table totals stay available. */
function expandBestUploadCoverage(
  hits: RetrievedChunk[],
  units: ChunkUnit[],
  query: string,
): RetrievedChunk[] {
  const bestUpload = hits.find((h) => h.doc.meta?.origin === "upload");
  if (!bestUpload) return hits;
  if (!/مجموع|جمع|اعتبار|مبلغ|بودجه|جدول/.test(normalize(query))) return hits;
  const tokens = tokenize(query);
  if (!tokens.length) return hits;
  const sameDoc = units.filter((unit) => unit.doc.id === bestUpload.doc.id);
  const rankedTokens = tokens
    .map((token) => ({
      token,
      n: sameDoc.filter((unit) => normalize(unit.chunkText).includes(token))
        .length,
    }))
    .filter((row) => row.n > 0)
    .sort((a, b) => a.n - b.n);
  const focus = rankedTokens[0]?.token;
  const seen = new Set(hits.map((h) => `${h.doc.id}#${h.chunkIndex ?? 0}`));
  const extra: RetrievedChunk[] = [];
  const candidates = sameDoc
    .filter((unit) => {
      const hay = normalize(unit.chunkText);
      return focus ? hay.includes(focus) : tokens.some((token) => hay.includes(token));
    })
    .sort((a, b) => {
      const aSum = /فرم شماره\s*2\s*-|فرم شماره\s*1|فرم شماره\s*\)?2-1\)?/.test(
        a.chunkText.slice(0, 500),
      )
        ? 1
        : 0;
      const bSum = /فرم شماره\s*2\s*-|فرم شماره\s*1|فرم شماره\s*\)?2-1\)?/.test(
        b.chunkText.slice(0, 500),
      )
        ? 1
        : 0;
      return bSum - aSum;
    });
  for (const unit of candidates) {
    const key = `${unit.doc.id}#${unit.chunkIndex}`;
    if (seen.has(key)) continue;
    seen.add(key);
    extra.push(toRetrieved(unit, Math.max(0.25, bestUpload.score * 0.7)));
    if (hits.length + extra.length >= 12) break;
  }
  return [...hits, ...extra].slice(0, 12);
}

const SOURCE_LABEL: Record<string, string> = {
  faq: "پاسخ‌های گذشته / پرسش‌های متداول",
  circular: "بخشنامه",
  law: "قوانین و ضوابط",
};

/** Below this raw match strength we abstain (no answer / no citations). */
const ABSTAIN_RAW_CONFIDENCE = 0.45;

const ABSTAIN_CONTENT =
  "متأسفانه در دانش سازمانی منتشرشده و معتبر، پاسخ مطمئنی پیدا نکردم. می‌توانم شما را به کارشناس زنده سازمان بهزیستی وصل کنم.";

export function buildAnswer(
  query: string,
  chunks: RetrievedChunk[],
): {
  content: string;
  confidence: number;
  handoffSuggested: boolean;
  citations: AnswerCitation[];
  abstained: boolean;
} {
  if (!chunks.length) {
    return {
      content: ABSTAIN_CONTENT,
      confidence: 0,
      handoffSuggested: true,
      citations: [],
      abstained: true,
    };
  }

  const best = chunks[0].score;
  const historicalOnly = chunks[0].doc.governance.validity === "available_unvalidated";
  const rawConfidence = Math.max(0, Math.min(1, best / 2.2));

  if (rawConfidence < ABSTAIN_RAW_CONFIDENCE) {
    return {
      content: ABSTAIN_CONTENT,
      confidence: 0,
      handoffSuggested: true,
      citations: [],
      abstained: true,
    };
  }

  const citations = chunks.map(toCitation);
  const confidence = Math.min(historicalOnly ? 0.4 : 1, rawConfidence);
  const handoffSuggested = historicalOnly || confidence < ABSTAIN_RAW_CONFIDENCE;
  const passage = chunkPassage(chunks[0]);
  let body = extractAnswerBody(passage, query);

  // Never ship the question back as the answer
  if (!body || isEchoOfQuestion(body, query)) {
    // Try other chunks for a real answer body
    for (const c of chunks.slice(1)) {
      const alt = extractAnswerBody(chunkPassage(c), query);
      if (alt && !isEchoOfQuestion(alt, query)) {
        body = alt;
        break;
      }
    }
  }
  if (!body || isEchoOfQuestion(body, query)) {
    return {
      content: ABSTAIN_CONTENT,
      confidence: 0,
      handoffSuggested: true,
      citations: [],
      abstained: true,
    };
  }

  const lines: string[] = [];
  if (historicalOnly) {
    lines.push(
      "توجه: این پاسخ از داده تاریخی دیده‌بان است و اعتبار قانونی یا به‌روز بودن آن تأیید نشده است.",
    );
    lines.push("");
  }
  lines.push("بر اساس دانش سازمانی منتشرشده:");
  lines.push("");
  lines.push(body);
  lines.push("");
  lines.push("منابع:");
  for (const c of citations) {
    const bits = [
      SOURCE_LABEL[c.source] ?? c.source,
      c.title,
      c.documentNumber ? `شماره ${c.documentNumber}` : null,
      c.version ? `نسخه ${c.version}` : null,
      c.date ? `تاریخ ${c.date}` : null,
      c.issuer ? `صادرکننده: ${c.issuer}` : null,
      `وضعیت: ${c.status}`,
      `امتیاز تطبیق: ${c.score.toFixed(2)}`,
    ].filter(Boolean);
    lines.push(`• ${bits.join(" | ")}`);
  }

  if (handoffSuggested) {
    lines.push("");
    lines.push(
      "اطمینان پاسخ پایین است. اگر مایلید، روی «اتصال به کارشناس زنده» بزنید تا گفتگو به کارشناس منتقل شود.",
    );
  }

  return {
    content: lines.join("\n"),
    confidence,
    handoffSuggested,
    citations,
    abstained: false,
  };
}

export function wantsHuman(text: string): boolean {
  const n = normalize(text);
  const triggers = [
    "کارشناس",
    "اپراتور",
    "انسان",
    "پشتیبان زنده",
    "اپراتور زنده",
    "صحبت با کارشناس",
    "وصلم کن",
    "اتصال به کارشناس",
    "agent",
    "human",
  ];
  return triggers.some((t) => n.includes(normalize(t)));
}
