import { summarizeUploadTableHits } from "./table-facts";
import type { RetrievedChunk } from "./types";

const SOURCE_LABEL: Record<string, string> = {
  faq: "پاسخ‌های گذشته / پرسش‌های متداول",
  circular: "بخشنامه",
  law: "قوانین و ضوابط",
};

export type OpenAiCompatibleConfig = {
  baseUrl: string;
  model: string;
  apiKey: string;
  enabled: boolean;
  timeoutMs: number;
};

export function getOpenAiCompatibleConfig(): OpenAiCompatibleConfig {
  const baseUrl = (process.env.OPENAI_COMPAT_BASE_URL || "").replace(/\/$/, "");
  const model = process.env.OPENAI_COMPAT_MODEL || "";
  const apiKey = process.env.OPENAI_COMPAT_API_KEY || "ollama";
  const enabled =
    (process.env.OPENAI_COMPAT_ENABLED || "true").toLowerCase() !== "false" &&
    Boolean(baseUrl && model);
  const timeoutMs = Number(process.env.OPENAI_COMPAT_TIMEOUT_MS || 90000);
  return { baseUrl, model, apiKey, enabled, timeoutMs };
}

export async function isOpenAiCompatibleReady(
  config = getOpenAiCompatibleConfig(),
): Promise<{ ok: boolean; models: string[]; error?: string }> {
  if (!config.enabled) {
    return { ok: false, models: [], error: "OpenAI-compatible provider is disabled." };
  }

  try {
    const res = await fetch(`${config.baseUrl}/models`, {
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      return { ok: false, models: [], error: `HTTP ${res.status}` };
    }

    const data = (await res.json()) as {
      data?: Array<{ id?: string; name?: string }>;
      models?: Array<{ id?: string; name?: string }>;
    };
    const models = (data.data ?? data.models ?? [])
      .map((item) => item.id || item.name || "")
      .filter(Boolean);
    const hasModel = models.some(
      (name) =>
        name === config.model ||
        name.startsWith(`${config.model}:`) ||
        name.split(":")[0] === config.model.split(":")[0],
    );

    return {
      ok: hasModel,
      models,
      error: hasModel
        ? undefined
        : `Model ${config.model} is not available. Installed: ${models.join(", ") || "—"}`,
    };
  } catch (err) {
    return {
      ok: false,
      models: [],
      error: err instanceof Error ? err.message : "OpenAI-compatible endpoint unreachable",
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

export async function generateWithOpenAiCompatible(args: {
  question: string;
  chunks: RetrievedChunk[];
  appId?: string;
  config?: OpenAiCompatibleConfig;
  /** Per-request model override (composer dropdown). */
  model?: string;
}): Promise<{ content: string; used: boolean; model?: string; error?: string }> {
  const base = args.config ?? getOpenAiCompatibleConfig();
  const override = (args.model || "").trim();
  const config: OpenAiCompatibleConfig = {
    ...base,
    model:
      override && override.toLowerCase() !== "auto" ? override : base.model,
  };
  if (!config.enabled) {
    return { content: "", used: false, error: "OpenAI-compatible provider is disabled." };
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
    const res = await fetch(`${config.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.apiKey}`,
      },
      signal: AbortSignal.timeout(config.timeoutMs),
      body: JSON.stringify({
        model: config.model,
        temperature: 0.2,
        max_tokens: 1536,
        // Qwen3.5 and similar thinking models otherwise burn the token budget
        // on reasoning and return empty content via Ollama's /v1 API.
        reasoning_effort: "none",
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
        used: false,
        error: `OpenAI-compatible HTTP ${res.status}: ${raw.slice(0, 200)}`,
      };
    }

    const data = (await res.json()) as {
      choices?: Array<{
        message?: { content?: string | null; reasoning?: string | null };
        finish_reason?: string;
      }>;
      model?: string;
    };
    const message = data.choices?.[0]?.message;
    let content = (message?.content || "").trim();
    if (!content && message?.reasoning) {
      // Last resort if thinking could not be disabled on the server.
      content = message.reasoning.trim();
    }
    if (!content) {
      const reason = data.choices?.[0]?.finish_reason;
      return {
        content: "",
        used: false,
        error:
          reason === "length"
            ? "Model used all tokens on thinking and returned no answer. Try again or raise max_tokens."
            : "Empty response from OpenAI-compatible model.",
      };
    }
    return { content, used: true, model: data.model ?? config.model };
  } catch (err) {
    return {
      content: "",
      used: false,
      error: err instanceof Error ? err.message : "OpenAI-compatible request failed",
    };
  }
}
