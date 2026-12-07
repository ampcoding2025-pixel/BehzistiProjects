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
    .replace(/[ي]/g, "ی")
    .replace(/[ك]/g, "ک")
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[^\u0600-\u06FFa-zA-Z0-9\s]/g, " ")
    .toLowerCase()
    .trim();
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
};

export function getRagMode(override?: RagMode): RagMode {
  if (override) return override;
  const raw = (process.env.RAG_MODE || "hybrid").trim().toLowerCase();
  return raw === "lexical" ? "lexical" : "hybrid";
}

function scoreLexical(doc: KnowledgeDoc, qTokens: string[]): number {
  const hay = normalize(`${doc.title} ${doc.text} ${doc.tags.join(" ")}`);
  let score = 0;
  for (const token of qTokens) {
    if (hay.includes(token)) score += 1;
    if (normalize(doc.title).includes(token)) score += 0.5;
    if (doc.tags.some((t) => normalize(t).includes(token))) score += 0.35;
  }
  if (doc.governance.validity === "available_unvalidated") score *= 0.55;
  return score / Math.sqrt(qTokens.length);
}

function rrfMerge(
  lexical: Array<{ doc: KnowledgeDoc; score: number }>,
  semantic: Array<{ doc: KnowledgeDoc; score: number }>,
  k = 60,
): Array<{ doc: KnowledgeDoc; score: number }> {
  const byId = new Map<
    string,
    { doc: KnowledgeDoc; lexRank: number; semRank: number; lex: number; sem: number }
  >();

  lexical.forEach((row, i) => {
    byId.set(row.doc.id, {
      doc: row.doc,
      lexRank: i + 1,
      semRank: 9999,
      lex: row.score,
      sem: 0,
    });
  });
  semantic.forEach((row, i) => {
    const prev = byId.get(row.doc.id);
    if (prev) {
      prev.semRank = i + 1;
      prev.sem = row.score;
    } else {
      // Semantic-only candidates need strong cosine; otherwise ignore (avoids off-topic bleed)
      if (row.score < 0.42) return;
      byId.set(row.doc.id, {
        doc: row.doc,
        lexRank: 9999,
        semRank: i + 1,
        lex: 0,
        sem: row.score,
      });
    }
  });

  return [...byId.values()]
    .map((row) => {
      // Require lexical evidence unless semantic is very strong
      if (row.lex < 0.35 && row.sem < 0.5) {
        return { doc: row.doc, score: 0 };
      }
      const rrf = 1 / (k + row.lexRank) + 1 / (k + row.semRank);
      // Lexical stays primary; semantic is a mild boost (keeps abstention calibration)
      const score = row.lex * 0.85 + row.sem * 0.55 + rrf * 8;
      return { doc: row.doc, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
}

/** Light title/token overlap re-rank on a candidate list. */
function rerank(
  query: string,
  rows: Array<{ doc: KnowledgeDoc; score: number }>,
): Array<{ doc: KnowledgeDoc; score: number }> {
  const qTokens = tokenize(query);
  return rows
    .map((row) => {
      let boost = 0;
      const title = normalize(row.doc.title);
      for (const t of qTokens) {
        if (title.includes(t)) boost += 0.18;
      }
      return { doc: row.doc, score: row.score + boost };
    })
    .sort((a, b) => b.score - a.score);
}

async function retrieveLexicalRows(
  docs: KnowledgeDoc[],
  query: string,
): Promise<Array<{ doc: KnowledgeDoc; score: number }>> {
  const qTokens = tokenize(query);
  if (!qTokens.length) return [];
  return docs
    .map((doc) => ({ doc, score: scoreLexical(doc, qTokens) }))
    .filter((x) => x.score > 0.2)
    .sort((a, b) => b.score - a.score);
}

async function retrieveSemanticRows(
  docs: KnowledgeDoc[],
  query: string,
): Promise<Array<{ doc: KnowledgeDoc; score: number }>> {
  const provider = getEmbeddingProvider();
  const q = await embedText(query, provider);
  const docVecs = await embedDocuments(
    docs.map((d) => ({
      id: d.id,
      text: `${d.title}\n${d.tags.join(" ")}\n${d.text}`.slice(0, 4000),
    })),
    provider,
  );
  const byId = new Map(docVecs.map((d) => [d.id, d.vector]));
  return docs
    .map((doc) => {
      const v = byId.get(doc.id);
      let score = v ? cosine(q.vector, v) : 0;
      if (doc.governance.validity === "available_unvalidated") score *= 0.55;
      return { doc, score };
    })
    .filter((x) => x.score > 0.22)
    .sort((a, b) => b.score - a.score);
}

/** Hybrid (default) or lexical retrieval — embeddings optional via EMBEDDING_PROVIDER. */
export async function retrieve(
  query: string,
  topKOrOpts: number | RetrieveOptions = 3,
  appId?: string,
): Promise<RetrievedChunk[]> {
  const opts: RetrieveOptions =
    typeof topKOrOpts === "number"
      ? { topK: topKOrOpts, appId, answersOnly: true }
      : { answersOnly: true, ...topKOrOpts };

  const topK = opts.topK ?? 3;
  const mode = getRagMode(opts.mode);
  const docs = (
    await loadKnowledge({ uploadVisibility: opts.uploadVisibility ?? null })
  ).filter((d) => {
    if (!matchesApp(d.appIds, opts.appId)) return false;
    if (!matchesCategories(d, opts.categoryIds)) return false;
    if (opts.answersOnly !== false && !isRetrievableForAnswers(d)) return false;
    return true;
  });

  const lexical = await retrieveLexicalRows(docs, query);
  if (mode === "lexical") {
    return lexical.filter((x) => x.score > 0.35).slice(0, topK);
  }

  const semantic = await retrieveSemanticRows(docs, query);
  const pool = rrfMerge(lexical.slice(0, 24), semantic.slice(0, 24));
  const ranked = rerank(query, pool);
  const lexScore = new Map(lexical.map((r) => [r.doc.id, r.score]));

  // Hybrid decides *order*; expose lexical score for abstention/confidence calibration
  return ranked
    .filter((x) => (lexScore.get(x.doc.id) ?? 0) > 0.35 || x.score > 0.9)
    .slice(0, topK)
    .map((x) => ({
      doc: x.doc,
      score: lexScore.get(x.doc.id) ?? Math.min(x.score, 0.9),
    }));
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

  // Weak hits (off-topic / wrong-app bleed via "*") → abstain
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

  const lines: string[] = [];
  if (historicalOnly) {
    lines.push(
      "توجه: این پاسخ از داده تاریخی دیده‌بان است و اعتبار قانونی یا به‌روز بودن آن تأیید نشده است.",
    );
    lines.push("");
  }
  lines.push("بر اساس دانش سازمانی منتشرشده:");
  lines.push("");
  lines.push(chunks[0].doc.text.split("\n").slice(1).join("\n").trim() || chunks[0].doc.text);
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

  void query;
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
