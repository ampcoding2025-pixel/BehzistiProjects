import { NextResponse } from "next/server";
import {
  getAiProvider,
  getAiProviderStatuses,
  type AiProvider,
} from "@/lib/ai-provider";
import { corsPreflight, withCors as applyCors } from "@/lib/http/cors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function OPTIONS(req: Request) {
  return corsPreflight(req);
}

/** Public model list for chat composer (auto + installed models). */
export async function GET(req: Request) {
  const withCors = (res: NextResponse) => applyCors(req, res);
  try {
    const [provider, statuses] = await Promise.all([
      getAiProvider(),
      getAiProviderStatuses(),
    ]);
    const status = statuses[provider as AiProvider];
    const current = status?.model || null;
    const models = Array.from(
      new Set(
        ["auto", ...(status?.models || []), ...(current && current !== "auto" ? [current] : [])].filter(
          Boolean,
        ) as string[],
      ),
    );
    return withCors(
      NextResponse.json(
        {
          provider,
          model: current || "auto",
          models,
          connected: Boolean(status?.connected),
          error: status?.error ?? null,
        },
        { headers: { "Cache-Control": "no-store" } },
      ),
    );
  } catch (error) {
    console.error("[ai models GET]", error);
    return withCors(
      NextResponse.json(
        {
          provider: "ollama",
          model: "auto",
          models: ["auto"],
          connected: false,
          error: "Could not load models.",
        },
        { status: 200, headers: { "Cache-Control": "no-store" } },
      ),
    );
  }
}
