import { randomUUID } from "crypto";
import path from "path";
import { mkdir, readFile, rename, writeFile } from "fs/promises";
import { CopilotClient, RuntimeConnection } from "@microsoft/copilot-sdk";
import { getOllamaConfig, isOllamaReady } from "@/lib/ollama";
import {
  getOpenAiCompatibleConfig,
  isOpenAiCompatibleReady,
} from "@/lib/openai-compatible";
import { summarizeUploadTableHits } from "@/lib/table-facts";
import type { RetrievedChunk } from "@/lib/types";

export type AiProvider = "ollama" | "openai" | "copilot";

export type AiProviderStatus = {
  connected: boolean;
  model: string | null;
  models: string[];
  error: string | null;
};

/** When false (default in production intent), Copilot is rejected; openai needs ALLOW_CLOUD_LLM or explicit allowlist. */
export function cloudLlmAllowed(): boolean {
  const raw = (process.env.ALLOW_CLOUD_LLM || "false").trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes";
}

/** Providers that may leave the org network (Copilot always; openai unless marked internal). */
export function isCloudProvider(provider: AiProvider): boolean {
  if (provider === "copilot") return true;
  if (provider === "openai") {
    // Internal OpenAI-compatible (e.g. on-prem Ollama /v1) is allowed without cloud flag.
    const base = (process.env.OPENAI_COMPAT_BASE_URL || "").trim().toLowerCase();
    const internal =
      base.includes("10.") ||
      base.includes("127.0.0.1") ||
      base.includes("localhost") ||
      (process.env.OPENAI_COMPAT_TREAT_AS_INTERNAL || "")
        .trim()
        .toLowerCase() === "true";
    return !internal;
  }
  return false;
}

export function assertProviderAllowed(provider: AiProvider): void {
  if (isCloudProvider(provider) && !cloudLlmAllowed()) {
    throw new Error(
      "ارائه‌دهنده ابری مجاز نیست (ALLOW_CLOUD_LLM=false). از Ollama یا endpoint داخلی استفاده کنید.",
    );
  }
}

const RUNTIME_DIR = path.join(process.cwd(), "data", "runtime");
const PROVIDER_FILE = path.join(RUNTIME_DIR, "ai-provider.json");

let copilotClientPromise: Promise<CopilotClient> | null = null;

function isProvider(value: unknown): value is AiProvider {
  return value === "ollama" || value === "openai" || value === "copilot";
}

export async function getAiProvider(): Promise<AiProvider> {
  let raw: string;
  try {
    raw = await readFile(PROVIDER_FILE, "utf8");
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      return "ollama";
    }
    throw error;
  }

  const parsed: unknown = JSON.parse(raw);
  if (
    typeof parsed !== "object" ||
    parsed === null ||
    !("provider" in parsed) ||
    !isProvider(parsed.provider)
  ) {
    throw new Error("Invalid AI provider configuration");
  }
  const provider = parsed.provider;
  // Soft-fallback: do not crash chat if a forbidden provider was persisted earlier.
  if (isCloudProvider(provider) && !cloudLlmAllowed()) {
    return "ollama";
  }
  return provider;
}

export async function setAiProvider(provider: AiProvider): Promise<void> {
  assertProviderAllowed(provider);
  await mkdir(RUNTIME_DIR, { recursive: true });
  const tempFile = path.join(RUNTIME_DIR, `ai-provider-${randomUUID()}.tmp`);
  await writeFile(tempFile, JSON.stringify({ provider }, null, 2), "utf8");
  await rename(tempFile, PROVIDER_FILE);
}

async function getCopilotClient(): Promise<CopilotClient> {
  if (!copilotClientPromise) {
    const client = new CopilotClient({
      mode: "coding-agent",
      runtime: RuntimeConnection.forSpawnedStdio(),
      github: { useLoggedInUser: true },
    });
    copilotClientPromise = client.start().then(
      () => client,
      (error: unknown) => {
        copilotClientPromise = null;
        throw error;
      },
    );
  }
  return copilotClientPromise;
}

export async function getCopilotStatus(): Promise<AiProviderStatus> {
  try {
    const client = await getCopilotClient();
    const auth = await client.getAuthStatus();
    if (!auth.isAuthenticated) {
      return {
        connected: false,
        model: null,
        models: [],
        error: "Not authenticated",
      };
    }

    const models = await client.listModels();
    const modelIds = models.map((model) => model.id);
    return {
      connected: modelIds.length > 0,
      model: "auto",
      models: modelIds,
      error: modelIds.length ? null : "No Copilot models are available for this account.",
    };
  } catch (error) {
    console.error("[copilot status]", error);
    return {
      connected: false,
      model: null,
      models: [],
      error: error instanceof Error ? error.message : "Could not connect to GitHub Copilot.",
    };
  }
}

export async function getAiProviderStatuses(): Promise<Record<AiProvider, AiProviderStatus>> {
  const ollamaConfig = getOllamaConfig();
  const openaiConfig = getOpenAiCompatibleConfig();
  const [ollamaStatus, openaiStatus, copilotStatus] = await Promise.all([
    isOllamaReady(ollamaConfig),
    isOpenAiCompatibleReady(openaiConfig),
    getCopilotStatus(),
  ]);
  return {
    ollama: {
      connected: ollamaConfig.enabled && ollamaStatus.ok,
      model: ollamaConfig.model,
      models: ollamaStatus.models,
      error: ollamaConfig.enabled ? (ollamaStatus.error ?? null) : "Ollama is disabled.",
    },
    openai: {
      connected: openaiConfig.enabled && openaiStatus.ok,
      model: openaiConfig.model || null,
      models: openaiStatus.models,
      error: openaiConfig.enabled
        ? (openaiStatus.error ?? null)
        : "OpenAI-compatible provider is disabled.",
    },
    copilot: copilotStatus,
  };
}

function buildContext(chunks: RetrievedChunk[], question?: string): string {
  if (!chunks.length) return "(هیچ سند مرتبطی یافت نشد)";
  const body = chunks
    .map((chunk, index) => {
      const source =
        chunk.doc.source === "faq"
          ? "پرسش‌های متداول"
          : chunk.doc.source === "circular"
            ? "بخشنامه"
            : "قوانین و ضوابط";
      const validity =
        chunk.doc.meta?.validity === "available_unvalidated"
          ? " · پاسخ تاریخی؛ اعتبارسنجی‌نشده"
          : "";
      const passage = (chunk.chunkText || chunk.doc.text || "").trim();
      return `[${index + 1}] (${source}${validity}) ${chunk.doc.title}\n${passage}`;
    })
    .join("\n\n");
  const facts = question ? summarizeUploadTableHits(question, chunks) : "";
  return facts ? `${facts}\n\n${body}` : body;
}

export async function generateWithCopilot(args: {
  question: string;
  chunks: RetrievedChunk[];
  appId: string;
  /** Per-request model override (composer dropdown). */
  model?: string;
}): Promise<{ content: string; model: string; error?: string }> {
  const client = await getCopilotClient();
  let session: Awaited<ReturnType<typeof client.createSession>> | null = null;
  const modelId = (args.model || "").trim() || "auto";
  try {
    session = await client.createSession({
      model: modelId,
      systemMessage: {
        mode: "replace",
        content: `تو دستیار هوشمند «سامانه هوشمند پاسخگویی و پشتیبانی سازمانی» سازمان بهزیستی کشور هستی.
فقط به فارسی رسمی و کوتاه پاسخ بده.
فقط بر اساس اسناد دانش سازمانی ارائه‌شده پاسخ بده.
هرگز متن سؤال کاربر را عیناً یا با بازنویسی جزئی به‌عنوان پاسخ برنگردان؛ باید پاسخ واقعی بدهی.
اگر سند به صورت «سؤال / پاسخ» است، فقط بخش پاسخ را استفاده کن.
اگر سند بارگذاری‌شده جدول یا موافقتنامه است، عدد دقیق را از همان متن نقل کن.
اگر «خلاصه ساخت‌یافته جدول» آمده، برای سؤال مجموع اعتبار همان عدد ردیف برنامه را جواب بده و مبلغ یک فعالیت زیرمجموعه را به‌جای مجموع نگذار.
جمله‌ای را نقل‌قول نکن مگر اینکه عین همان عبارت در سند باشد.
پاسخ‌های تاریخی دیده‌بان اعتبارسنجی نشده‌اند؛ آن‌ها را قانون یا وضعیت قطعی و جاری معرفی نکن و در صورت استناد، تاریخی‌بودنشان را روشن کن.
اگر اسناد کافی نیست یا مطمئن نیستی، صریح بگو نمی‌دانم و پیشنهاد اتصال به کارشناس زنده بده.
عدد یا قانون قطعی اختراع نکن.
در پایان، منابع استفاده‌شده را با شماره سند ذکر کن.
دامنه برنامه: ${args.appId}`,
      },
      tools: { availableTools: [] },
    });
    const response = await session.sendAndWait(
      {
        prompt: `اسناد دانش:\n${buildContext(args.chunks, args.question)}\n\nسؤال کاربر:\n${args.question}`,
      },
      90000,
    );
    const content = response?.data.content.trim();
    if (!content) {
      return { content: "", model: "auto", error: "GitHub Copilot returned an empty response." };
    }
    return { content, model: response?.data.model ?? "auto" };
  } catch (error) {
    return {
      content: "",
      model: "auto",
      error: error instanceof Error ? error.message : "GitHub Copilot request failed.",
    };
  } finally {
    if (session) await client.deleteSession(session.sessionId);
  }
}
