import {
  generateWithOpenAiCompatible,
  getOpenAiCompatibleConfig,
} from "@/lib/openai-compatible";
import type { RetrievedChunk } from "@/lib/types";

export type TaxonomySuggestion = {
  taxonomy: string;
  rationale?: string;
  confidence?: number;
  provider: "openai" | "lexical";
};

export type TaxonomySuggestArgs = {
  inquiryText: string;
  knownDidbanTaxonomy?: string;
  taxonomyTree?: string;
  inferredCorrectTaxonomy?: string;
  staffInitialTaxonomy?: string;
};

/** Coarse Didban-style Class · Subject hints (tree leaf pattern). */
const TAXONOMY_HINTS = [
  "راهنمایی · حق پرستاری",
  "راهنمایی · مستمری توانبخشی",
  "راهنمایی · وام اشتغال",
  "راهنمایی · کمک موردی",
  "راهنمایی · ایاب و ذهاب",
  "شکایت · تأخیر در پرداخت",
  "گزارش · تشکیل پرونده",
  "پیشنهاد · بهبود خدمات",
  "راهنمایی · یارانه مراکز",
  "سایر / نیاز به کارشناس",
];

export function suggestTaxonomyLexical(
  inquiryText: string,
): TaxonomySuggestion {
  const inquiry = inquiryText.trim();
  if (!inquiry) {
    return {
      taxonomy: "سایر / نیاز به کارشناس",
      rationale: "متن درخواست خالی است.",
      confidence: 0,
      provider: "lexical",
    };
  }
  const q = inquiry.toLowerCase();
  const rules: Array<{ re: RegExp; taxonomy: string }> = [
    { re: /حق\s*پرستار|مددکار/, taxonomy: "راهنمایی · حق پرستاری" },
    { re: /مستمری|واریز/, taxonomy: "راهنمایی · مستمری توانبخشی" },
    { re: /وام|اشتغال/, taxonomy: "راهنمایی · وام اشتغال" },
    { re: /کمک\s*موردی/, taxonomy: "راهنمایی · کمک موردی" },
    { re: /ایاب|ذهاب|حمل/, taxonomy: "راهنمایی · ایاب و ذهاب" },
    { re: /یارانه|مراکز/, taxonomy: "راهنمایی · یارانه مراکز" },
    { re: /پرونده|تشکیل/, taxonomy: "گزارش · تشکیل پرونده" },
    { re: /شکایت|اعتراض/, taxonomy: "شکایت · تأخیر در پرداخت" },
    {
      re: /پیام\s*های?\s*صوتی|غیر\s*قابل\s*پیگیری/,
      taxonomy: "گزارش · پیامهای صوتی غیر قابل پیگیری",
    },
  ];
  for (const rule of rules) {
    if (rule.re.test(q)) {
      return {
        taxonomy: rule.taxonomy,
        rationale: "پیشنهاد واژه‌ای بر اساس کلیدواژه متن.",
        confidence: 0.55,
        provider: "lexical",
      };
    }
  }
  return {
    taxonomy: "سایر / نیاز به کارشناس",
    rationale: "طبقه‌بندی قطعی از متن استخراج نشد.",
    confidence: 0.2,
    provider: "lexical",
  };
}

function parseModelJson(raw: string): {
  taxonomy?: string;
  rationale?: string;
  confidence?: number;
} | null {
  const trimmed = raw.trim();
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fence?.[1]?.trim() || trimmed;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(body.slice(start, end + 1)) as {
      taxonomy?: string;
      rationale?: string;
      confidence?: number;
    };
  } catch {
    return null;
  }
}

function buildPrompt(inquiry: string, opts?: TaxonomySuggestArgs): string {
  return [
    "نقش تو: طبقه‌بند درخواست‌های سازمان بهزیستی مطابق درخت دیده‌بان.",
    "خروجی فقط JSON: {\"taxonomy\":\"کلاس · موضوع\",\"rationale\":\"یک جمله\",\"confidence\":0.0}",
    "taxonomy را به صورت SubjectClass · Subject بنویس (مثل «راهنمایی · حق پرستاری»).",
    opts?.taxonomyTree
      ? `درخت نهایی پرونده: ${opts.taxonomyTree}`
      : "",
    opts?.staffInitialTaxonomy
      ? `طبقه‌بندی اولیه کارشناس (ممکن است غلط باشد): ${opts.staffInitialTaxonomy}`
      : "",
    opts?.inferredCorrectTaxonomy
      ? `طبقه‌بندی تثبیت‌شده پس از مسیر درست کارتابل: ${opts.inferredCorrectTaxonomy}`
      : opts?.knownDidbanTaxonomy
        ? `طبقه‌بندی نهایی Cookie: ${opts.knownDidbanTaxonomy}`
        : "",
    `نمونه برگ‌ها: ${TAXONOMY_HINTS.join("، ")}`,
    `متن درخواست:\n${inquiry.slice(0, 900)}`,
  ]
    .filter(Boolean)
    .join("\n");
}

const EMPTY_CHUNKS: RetrievedChunk[] = [];

/** OpenAI-compatible model only (no Ollama). Returns null if disabled/failed. */
export async function suggestTaxonomyOpenAi(
  args: TaxonomySuggestArgs,
): Promise<TaxonomySuggestion | null> {
  const inquiry = args.inquiryText.trim();
  if (!inquiry) return null;
  const openaiCfg = getOpenAiCompatibleConfig();
  if (!openaiCfg.enabled) return null;

  try {
    const llm = await generateWithOpenAiCompatible({
      question: buildPrompt(inquiry, args),
      chunks: EMPTY_CHUNKS,
      appId: "taxonomy-suggest",
      config: openaiCfg,
    });
    if (llm.used && llm.content) {
      const parsed = parseModelJson(llm.content);
      if (parsed?.taxonomy?.trim()) {
        return {
          taxonomy: parsed.taxonomy.trim(),
          rationale: parsed.rationale?.trim(),
          confidence:
            typeof parsed.confidence === "number"
              ? Math.min(1, Math.max(0, parsed.confidence))
              : undefined,
          provider: "openai",
        };
      }
    }
  } catch (err) {
    console.warn("[taxonomy-suggest] openai failed", err);
  }
  return null;
}

/** @deprecated Prefer suggestTaxonomyLexical / suggestTaxonomyOpenAi for progressive UI. */
export async function suggestTaxonomyForInquiry(
  args: TaxonomySuggestArgs,
): Promise<{
  lexical: TaxonomySuggestion;
  openai: TaxonomySuggestion | null;
  primary: TaxonomySuggestion;
}> {
  const lexical = suggestTaxonomyLexical(args.inquiryText);
  const openai = await suggestTaxonomyOpenAi(args);
  return { lexical, openai, primary: openai || lexical };
}
