import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";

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
  question: string;
  totalMs: number;
  provider: string;
  model?: string | null;
  confidence?: number | null;
  handoffSuggested: boolean;
  status: string;
  steps: AgentTraceStep[];
};

const RUNTIME = path.join(process.cwd(), "data", "runtime");
const TRACES_FILE = path.join(RUNTIME, "agent-traces.json");
const MAX_TRACES = 80;

type StoreShape = { traces: AgentTrace[] };

async function ensureStore(): Promise<StoreShape> {
  await mkdir(RUNTIME, { recursive: true });
  try {
    const raw = await readFile(TRACES_FILE, "utf8");
    const parsed = JSON.parse(raw) as StoreShape;
    return { traces: Array.isArray(parsed.traces) ? parsed.traces : [] };
  } catch {
    const empty: StoreShape = { traces: [] };
    await writeFile(TRACES_FILE, JSON.stringify(empty, null, 2), "utf8");
    return empty;
  }
}

export async function saveAgentTrace(trace: AgentTrace): Promise<void> {
  const store = await ensureStore();
  store.traces = [trace, ...store.traces].slice(0, MAX_TRACES);
  await writeFile(TRACES_FILE, JSON.stringify(store, null, 2), "utf8");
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
    this.steps.push({
      ...partial,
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
    return {
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      sessionId: input.sessionId,
      appId: input.appId,
      question: input.question.slice(0, 500),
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
