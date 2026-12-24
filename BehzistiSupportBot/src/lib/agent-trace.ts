import { mkdir, readFile } from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";
import { writeJsonAtomic, runtimeDir } from "@/lib/persist/atomic";
import { fingerprintText, redactPii } from "@/lib/privacy/pii";

export type AgentTraceStepStatus = "ok" | "skip" | "warn" | "error";

export type AgentTraceStep = {
  id: string;
  label: string;
  labelFa: string;
  status: AgentTraceStepStatus;
  durationMs: number;
  detail?: string;
  meta?: Record<string, string | number | boolean | null>;
};

export type AgentTrace = {
  id: string;
  createdAt: string;
  sessionId: string;
  appId: string;
  /** Redacted / minimized question text for privacy */
  question: string;
  questionFingerprint?: string;
  totalMs: number;
  provider: string;
  model?: string | null;
  confidence?: number | null;
  handoffSuggested: boolean;
  status: string;
  steps: AgentTraceStep[];
};

const TRACES_FILE = path.join(runtimeDir(), "agent-traces.json");
const MAX_TRACES = Number(process.env.TRACE_MAX_RETAIN || 80) || 80;
const STORE_FULL_QUESTION =
  (process.env.TRACE_STORE_FULL_QUESTION || "").trim().toLowerCase() === "true";

type StoreShape = { traces: AgentTrace[] };

async function ensureStore(): Promise<StoreShape> {
  await mkdir(runtimeDir(), { recursive: true });
  try {
    const raw = await readFile(TRACES_FILE, "utf8");
    const parsed = JSON.parse(raw) as StoreShape;
    return { traces: Array.isArray(parsed.traces) ? parsed.traces : [] };
  } catch {
    const empty: StoreShape = { traces: [] };
    await writeJsonAtomic(TRACES_FILE, empty);
    return empty;
  }
}

export async function saveAgentTrace(trace: AgentTrace): Promise<void> {
  const store = await ensureStore();
  store.traces = [trace, ...store.traces].slice(0, Math.max(10, MAX_TRACES));
  await writeJsonAtomic(TRACES_FILE, store);
}

export async function listAgentTraces(limit = 30): Promise<AgentTrace[]> {
  const store = await ensureStore();
  return store.traces.slice(0, Math.max(1, Math.min(limit, MAX_TRACES)));
}

export async function getAgentTrace(id: string): Promise<AgentTrace | null> {
  const store = await ensureStore();
  return store.traces.find((t) => t.id === id) ?? null;
}

/** Static blueprint of the agentic pipeline (for setup / docs UI). */
export const PIPELINE_BLUEPRINT: Array<{
  id: string;
  label: string;
  labelFa: string;
  description: string;
  descriptionFa: string;
}> = [
  {
    id: "intake",
    label: "Receive message",
    labelFa: "دریافت پیام",
    description: "Validate input, resolve appId and session.",
    descriptionFa: "اعتبارسنجی ورودی، تعیین appId و جلسه گفتگو.",
  },
  {
    id: "human-intent",
    label: "Human handoff intent",
    labelFa: "تشخیص درخواست کارشناس",
    description: "Detect explicit ask for a live agent.",
    descriptionFa: "تشخیص درخواست صریح برای کارشناس زنده.",
  },
  {
    id: "provider-gate",
    label: "AI provider gate",
    labelFa: "بررسی ارائه‌دهنده هوش مصنوعی",
    description: "Check selected provider connectivity (Ollama / OpenAI / Copilot).",
    descriptionFa: "بررسی اتصال ارائه‌دهنده انتخاب‌شده (Ollama / OpenAI / Copilot).",
  },
  {
    id: "retrieve",
    label: "Knowledge retrieval",
    labelFa: "بازیابی دانش",
    description: "Lexical search over FAQ, circulars, laws, Didban sync.",
    descriptionFa: "جستجوی واژگانی روی FAQ، بخشنامه، قانون و دانش همگام‌شده دیده‌بان.",
  },
  {
    id: "lexical-answer",
    label: "Lexical answer draft",
    labelFa: "پاسخ اولیه واژگانی",
    description: "Build a grounded draft + confidence from top chunks.",
    descriptionFa: "ساخت پیش‌نویس مبتنی بر منبع و محاسبه اطمینان.",
  },
  {
    id: "llm-generate",
    label: "LLM generation",
    labelFa: "تولید با مدل زبانی",
    description: "Optional LLM rewrite over retrieved chunks only.",
    descriptionFa: "بازنویسی اختیاری با مدل زبانی فقط روی قطعات بازیابی‌شده.",
  },
  {
    id: "handoff-decide",
    label: "Handoff decision",
    labelFa: "تصمیم ارجاع",
    description: "Queue for live agent when confidence is low or model abstains.",
    descriptionFa: "صف کارشناس زنده در اطمینان پایین یا امتناع مدل.",
  },
  {
    id: "persist",
    label: "Persist reply",
    labelFa: "ذخیره پاسخ",
    description: "Append assistant message and sources to the session store.",
    descriptionFa: "افزودن پیام دستیار و منابع به حافظه جلسه.",
  },
];

export class TraceBuilder {
  private startedAt = Date.now();
  private stepStartedAt = Date.now();
  private steps: AgentTraceStep[] = [];

  beginStep() {
    this.stepStartedAt = Date.now();
  }

  addStep(
    partial: Omit<AgentTraceStep, "durationMs"> & { durationMs?: number },
  ): void {
    const durationMs =
      partial.durationMs ?? Math.max(0, Date.now() - this.stepStartedAt);
    const detail = partial.detail
      ? redactPii(partial.detail, { maxLen: 300 }).text
      : undefined;
    this.steps.push({
      ...partial,
      detail,
      durationMs,
    });
    this.stepStartedAt = Date.now();
  }

  build(input: {
    sessionId: string;
    appId: string;
    question: string;
    provider: string;
    model?: string | null;
    confidence?: number | null;
    handoffSuggested: boolean;
    status: string;
  }): AgentTrace {
    const redacted = redactPii(input.question, { maxLen: 500 });
    const question = STORE_FULL_QUESTION
      ? redacted.text
      : fingerprintText(redacted.text);

    return {
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      sessionId: input.sessionId,
      appId: input.appId,
      question,
      questionFingerprint: fingerprintText(redacted.text),
      totalMs: Math.max(0, Date.now() - this.startedAt),
      provider: input.provider,
      model: input.model ?? null,
      confidence: input.confidence ?? null,
      handoffSuggested: input.handoffSuggested,
      status: input.status,
      steps: this.steps,
    };
  }
}
