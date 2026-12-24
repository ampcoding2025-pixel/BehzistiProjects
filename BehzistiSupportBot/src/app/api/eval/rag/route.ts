import { NextResponse } from "next/server";
import { readFile } from "fs/promises";
import path from "path";
import { buildAnswer, getRagMode, retrieve, wantsHuman, type RagMode } from "@/lib/rag";
import { getEmbeddingProvider } from "@/lib/embeddings";
import { requireAuth } from "@/lib/http/authz";
import { invalidateKnowledgeCache } from "@/lib/knowledge";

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
  type?: string;
  question: string;
  appId?: string;
  categoryIds?: string[];
  expect: Expect;
};

type CaseResult = {
  id: string;
  pass: boolean;
  reasons: string[];
  chunkIds: string[];
  confidence?: number;
  abstained?: boolean;
  wantsHuman?: boolean;
};

export async function POST(req: Request) {
  // Allow local CI without cookie when EVAL_OPEN=true
  const open = (process.env.EVAL_OPEN || "").trim().toLowerCase() === "true";
  if (!open) {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.error;
  }

  let cases: Case[] = [];
  let mode: RagMode | undefined;
  try {
    const body = (await req.json()) as { cases?: Case[]; mode?: RagMode };
    mode = body.mode;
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
  const ragMode = getRagMode(mode);
  const results: CaseResult[] = [];

  for (const c of cases) {
    const reasons: string[] = [];
    if (c.expect.wantsHuman) {
      const hit = wantsHuman(c.question);
      if (!hit) reasons.push("expected wantsHuman=true");
      results.push({
        id: c.id,
        pass: reasons.length === 0,
        reasons,
        chunkIds: [],
        wantsHuman: hit,
      });
      continue;
    }

    const chunks = await retrieve(c.question, {
      topK: 3,
      appId: c.appId,
      categoryIds: c.categoryIds,
      answersOnly: true,
      mode: ragMode,
    });
    const built = buildAnswer(c.question, chunks);
    const chunkIds = chunks.map((x) => x.doc.id);

    if (typeof c.expect.minChunks === "number" && chunks.length < c.expect.minChunks) {
      reasons.push(`minChunks: got ${chunks.length}, want >= ${c.expect.minChunks}`);
    }
    if (c.expect.mustAbstain && !built.abstained && chunks.length > 0) {
      reasons.push("expected abstention / no chunks");
    }
    if (c.expect.mustAbstain === false && built.abstained) {
      reasons.push("unexpected abstention");
    }
    if (c.expect.preferredDocIds?.length) {
      const hit = c.expect.preferredDocIds.some((id) => chunkIds.includes(id));
      if (!hit) {
        reasons.push(
          `preferredDocIds not in top results (got ${chunkIds.join(",") || "none"})`,
        );
      }
    }

    results.push({
      id: c.id,
      pass: reasons.length === 0,
      reasons,
      chunkIds,
      confidence: built.confidence,
      abstained: built.abstained,
    });
  }

  const passed = results.filter((r) => r.pass).length;
  const total = results.length;
  return NextResponse.json({
    total,
    passed,
    failed: total - passed,
    passRate: total ? passed / total : 0,
    ragMode,
    embeddingProvider: getEmbeddingProvider(),
    results,
  });
}
