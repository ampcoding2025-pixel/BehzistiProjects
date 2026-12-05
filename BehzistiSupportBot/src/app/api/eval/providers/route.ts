import { NextResponse } from "next/server";
import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";
import { buildAnswer, retrieve, wantsHuman } from "@/lib/rag";
import { requireAuth } from "@/lib/http/authz";
import { invalidateKnowledgeCache } from "@/lib/knowledge";
import { generateWithOllama, getOllamaConfig, isOllamaReady } from "@/lib/ollama";
import {
  generateWithOpenAiCompatible,
  getOpenAiCompatibleConfig,
  isOpenAiCompatibleReady,
} from "@/lib/openai-compatible";
import { getAiProvider, setAiProvider, type AiProvider } from "@/lib/ai-provider";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Expect = {
  minChunks?: number;
  preferredDocIds?: string[];
  mustAbstain?: boolean;
  wantsHuman?: boolean;
};

type Case = {
  id: string;
  question: string;
  appId?: string;
  categoryIds?: string[];
  expect: Expect;
};

type ProviderKey = "lexical" | "ollama" | "openai";

function looksAbstained(text: string): boolean {
  return /نمی[‌ ]?دانم|پاسخ مطمئنی|اطمینان ندارم|کارشناس زنده/i.test(text);
}

async function scoreProvider(
  key: ProviderKey,
  cases: Case[],
): Promise<{
  provider: ProviderKey;
  available: boolean;
  model: string | null;
  error?: string;
  total: number;
  passed: number;
  passRate: number;
  results: Array<{ id: string; pass: boolean; reasons: string[] }>;
}> {
  if (key === "ollama") {
    const cfg = getOllamaConfig();
    const ready = await isOllamaReady(cfg);
    if (!cfg.enabled || !ready.ok) {
      return {
        provider: key,
        available: false,
        model: cfg.model,
        error: ready.error || "Ollama unavailable",
        total: 0,
        passed: 0,
        passRate: 0,
        results: [],
      };
    }
  }
  if (key === "openai") {
    const cfg = getOpenAiCompatibleConfig();
    const ready = await isOpenAiCompatibleReady(cfg);
    if (!ready.ok) {
      return {
        provider: key,
        available: false,
        model: cfg.model || null,
        error: ready.error || "OpenAI-compatible provider not ready",
        total: 0,
        passed: 0,
        passRate: 0,
        results: [],
      };
    }
  }

  const results: Array<{ id: string; pass: boolean; reasons: string[] }> = [];
  let model: string | null = key === "lexical" ? "buildAnswer" : null;

  for (const c of cases) {
    const reasons: string[] = [];
    if (c.expect.wantsHuman) {
      const hit = wantsHuman(c.question);
      if (!hit) reasons.push("expected wantsHuman=true");
      results.push({ id: c.id, pass: reasons.length === 0, reasons });
      continue;
    }

    const chunks = await retrieve(c.question, {
      topK: 3,
      appId: c.appId,
      categoryIds: c.categoryIds,
      answersOnly: true,
    });

    let content = "";
    let abstained = false;
    let confidence = 0;
    const chunkIds = chunks.map((x) => x.doc.id);

    if (key === "lexical") {
      const built = buildAnswer(c.question, chunks);
      content = built.content;
      abstained = built.abstained;
      confidence = built.confidence;
    } else if (key === "ollama") {
      const cfg = getOllamaConfig();
      const llm = await generateWithOllama({
        question: c.question,
        chunks,
        appId: c.appId,
        config: cfg,
      });
      model = llm.model || cfg.model;
      if (!llm.usedOllama || !llm.content) {
        reasons.push(llm.error || "ollama_failed");
        results.push({ id: c.id, pass: false, reasons });
        continue;
      }
      content = llm.content;
      abstained = !chunks.length || looksAbstained(content);
      confidence = abstained ? 0 : chunks[0] ? Math.min(1, chunks[0].score / 2.2) : 0;
    } else {
      const cfg = getOpenAiCompatibleConfig();
      const llm = await generateWithOpenAiCompatible({
        question: c.question,
        chunks,
        appId: c.appId,
        config: cfg,
      });
      model = llm.model || cfg.model || null;
      if (!llm.used || !llm.content) {
        reasons.push(llm.error || "openai_failed");
        results.push({ id: c.id, pass: false, reasons });
        continue;
      }
      content = llm.content;
      abstained = !chunks.length || looksAbstained(content);
      confidence = abstained ? 0 : chunks[0] ? Math.min(1, chunks[0].score / 2.2) : 0;
    }

    if (typeof c.expect.minChunks === "number" && chunks.length < c.expect.minChunks) {
      reasons.push(`minChunks: got ${chunks.length}`);
    }
    if (c.expect.mustAbstain && !abstained) {
      reasons.push("expected abstention");
    }
    if (c.expect.mustAbstain === false && abstained) {
      reasons.push("unexpected abstention");
    }
    if (c.expect.preferredDocIds?.length) {
      const hit = c.expect.preferredDocIds.some((id) => chunkIds.includes(id));
      if (!hit) reasons.push(`preferredDocIds missing (got ${chunkIds.join(",") || "none"})`);
    }
    void content;
    void confidence;
    results.push({ id: c.id, pass: reasons.length === 0, reasons });
  }

  const passed = results.filter((r) => r.pass).length;
  const total = results.length;
  return {
    provider: key,
    available: true,
    model,
    total,
    passed,
    passRate: total ? passed / total : 0,
    results,
  };
}

export async function POST(req: Request) {
  const open = (process.env.EVAL_OPEN || "").trim().toLowerCase() === "true";
  if (!open) {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.error;
  }

  let cases: Case[] = [];
  let persistChoice = true;
  try {
    const body = (await req.json()) as {
      cases?: Case[];
      persistChoice?: boolean;
      providers?: ProviderKey[];
    };
    persistChoice = body.persistChoice !== false;
    if (body.cases?.length) {
      cases = body.cases;
    } else {
      const raw = await readFile(
        path.join(process.cwd(), "data", "eval", "golden-set.json"),
        "utf8",
      );
      cases = (JSON.parse(raw) as { cases: Case[] }).cases;
    }
  } catch {
    return NextResponse.json({ error: "Invalid eval payload / golden set" }, { status: 400 });
  }

  invalidateKnowledgeCache();
  const providers: ProviderKey[] = ["lexical", "ollama", "openai"];
  const comparisons = [];
  for (const p of providers) {
    comparisons.push(await scoreProvider(p, cases));
  }

  const available = comparisons.filter((c) => c.available && c.total > 0);
  available.sort((a, b) => b.passRate - a.passRate || b.passed - a.passed);
  const winner = available[0] || comparisons.find((c) => c.provider === "lexical")!;

  const envOverride = (process.env.ANSWER_PROVIDER || "").trim().toLowerCase();
  const chosen: ProviderKey =
    envOverride === "ollama" || envOverride === "openai" || envOverride === "lexical"
      ? envOverride
      : winner.provider;

  const report = {
    generatedAt: new Date().toISOString(),
    chosen,
    winner: winner.provider,
    envOverride: envOverride || null,
    comparisons,
  };

  const reportsDir = path.join(process.cwd(), "data", "eval", "reports");
  await mkdir(reportsDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  await writeFile(
    path.join(reportsDir, `providers-${stamp}.json`),
    JSON.stringify(report, null, 2),
    "utf8",
  );
  await writeFile(
    path.join(process.cwd(), "data", "eval", "chosen-provider.json"),
    JSON.stringify(
      {
        provider: chosen,
        model: comparisons.find((c) => c.provider === chosen)?.model ?? null,
        recordedAt: report.generatedAt,
        basis: envOverride ? "ANSWER_PROVIDER env" : "golden-set passRate",
        passRate: comparisons.find((c) => c.provider === chosen)?.passRate ?? null,
      },
      null,
      2,
    ),
    "utf8",
  );

  if (persistChoice && (chosen === "ollama" || chosen === "openai")) {
    try {
      const current = await getAiProvider();
      if (current !== chosen) {
        await setAiProvider(chosen as AiProvider);
      }
    } catch {
      // ignore runtime write failures in eval
    }
  }

  return NextResponse.json(report);
}
