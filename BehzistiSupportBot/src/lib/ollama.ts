import { summarizeUploadTableHits } from "./table-facts";
import type { RetrievedChunk } from "./types";

const SOURCE_LABEL: Record<string, string> = {
  faq: "پاسخ‌های گذشته / پرسش‌های متداول",
  circular: "بخشنامه",
  law: "قوانین و ضوابط",
};

export type OllamaConfig = {
  baseUrl: string;
  model: string;
  enabled: boolean;
  timeoutMs: number;
};

export function getOllamaConfig(): OllamaConfig {
  const baseUrl = (process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434").replace(/\/$/, "");
  const model = process.env.OLLAMA_MODEL || "llama3.2";
  const enabled =
    (process.env.OLLAMA_ENABLED || "true").toLowerCase() !== "false" &&
    Boolean(baseUrl && model);
  const timeoutMs = Number(process.env.OLLAMA_TIMEOUT_MS || 90000);
  return { baseUrl, model, enabled, timeoutMs };
}

export async function isOllamaReady(config = getOllamaConfig()): Promise<{
  ok: boolean;
  models: string[];
  error?: string;
}> {
  try {
    const res = await fetch(`${config.baseUrl}/api/tags`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return { ok: false, models: [], error: `HTTP ${res.status}` };
    const data = (await res.json()) as { models?: Array<{ name: string }> };
    const models = (data.models ?? []).map((m) => m.name);
    const hasModel = models.some(
      (n) => n === config.model || n.startsWith(`${config.model}:`) || n.split(":")[0] === config.model,
    );
    return {
      ok: hasModel,
      models,
      error: hasModel ? undefined : `مدل ${config.model} نصب نیست. مدل‌های موجود: ${models.join(", ") || "—"}`,
    };
  } catch (err) {
    return {
      ok: false,
      models: [],
      error: err instanceof Error ? err.message : "Ollama در دسترس نیست",
    };
  }
}

function buildContext(chunks: RetrievedChunk[], question?: string): string {
  if (!chunks.length) return "(هیچ سند مرتبطی یافت نشد)";
  const body = chunks
    .map((c, i) => {
      const label = SOURCE_LABEL[c.doc.source] ?? c.doc.source;
      const validity =
        c.doc.meta?.validity === "available_unvalidated"
          ? " · پاسخ تاریخی؛ اعتبارسنجی‌نشده"
          : "";
      const passage = (c.chunkText || c.doc.text || "").trim();
      return `[${i + 1}] (${label}${validity}) ${c.doc.title}\n${passage}`;
    })
    .join("\n\n");
  const facts = question ? summarizeUploadTableHits(question, chunks) : "";
  return facts ? `${facts}\n\n${body}` : body;
}

export async function generateWithOllama(args: {
  question: string;
  chunks: RetrievedChunk[];
  appId?: string;
  config?: OllamaConfig;
  /** Per-request model override (composer dropdown). */
  model?: string;
}): Promise<{ content: string; usedOllama: boolean; model?: string; error?: string }> {
  const base = args.config ?? getOllamaConfig();
  const override = (args.model || "").trim();
  const config: OllamaConfig = {
    ...base,
    model:
      override && override.toLowerCase() !== "auto" ? override : base.model,
  };
  if (!config.enabled) {
    return { content: "", usedOllama: false, error: "Ollama غیرفعال است" };
  }

  const system = `تو دستیار هوشمند «سامانه هوشمند پاسخگویی و پشتیبانی سازمانی» سازمان بهزیستی کشور هستی.
فقط به فارسی رسمی و کوتاه پاسخ بده.
فقط از روی اسناد دانش سازمانی که در اختیار داری پاسخ بده.
هرگز متن سؤال کاربر را عیناً یا با بازنویسی جزئی به‌عنوان پاسخ برنگردان؛ باید پاسخ واقعی بدهی.
اگر سند به صورت «سؤال / پاسخ» است، فقط بخش پاسخ را استفاده کن.
اگر سند بارگذاری‌شده جدول یا موافقتنامه است، عدد دقیق را از همان متن نقل کن.
اگر «خلاصه ساخت‌یافته جدول» آمده، برای سؤال مجموع اعتبار همان عدد ردیف برنامه را جواب بده و مبلغ یک فعالیت زیرمجموعه را به‌جای مجموع نگذار.
جمله‌ای را نقل‌قول نکن مگر اینکه عین همان عبارت در سند باشد.
پاسخ‌های تاریخی دیده‌بان اعتبارسنجی نشده‌اند؛ آن‌ها را قانون یا وضعیت قطعی و جاری معرفی نکن و در صورت استناد، تاریخی‌بودنشان را روشن کن.
اگر اسناد کافی نیست یا مطمئن نیستی، صریح بگو نمی‌دانم و پیشنهاد اتصال به کارشناس زنده بده.
عدد یا قانون قطعی اختراع نکن.
در پایان، منابع استفاده‌شده را با شماره سند ذکر کن.
دامنه برنامه: ${args.appId || "عمومی"}`;

  const user = `اسناد دانش:
${buildContext(args.chunks, args.question)}

سؤال کاربر:
${args.question}`;

  try {
    const res = await fetch(`${config.baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(config.timeoutMs),
      body: JSON.stringify({
        model: config.model,
        stream: false,
        options: {
          temperature: 0.2,
          num_predict: 512,
        },
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
    });

    if (!res.ok) {
      const raw = await res.text();
      return {
        content: "",
        usedOllama: false,
        error: `Ollama HTTP ${res.status}: ${raw.slice(0, 200)}`,
      };
    }

    const data = (await res.json()) as {
      message?: { content?: string };
      response?: string;
    };
    const content = (data.message?.content || data.response || "").trim();
    if (!content) {
      return { content: "", usedOllama: false, error: "پاسخ خالی از Ollama" };
    }
    return { content, usedOllama: true, model: config.model };
  } catch (err) {
    return {
      content: "",
      usedOllama: false,
      error: err instanceof Error ? err.message : "خطای Ollama",
    };
  }
}
