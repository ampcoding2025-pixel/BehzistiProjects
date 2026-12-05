import { NextResponse } from "next/server";
import {
  getAgentTrace,
  listAgentTraces,
  PIPELINE_BLUEPRINT,
} from "@/lib/agent-trace";
import { getAiProvider, getAiProviderStatuses } from "@/lib/ai-provider";
import { getOllamaConfig } from "@/lib/ollama";
import { withCors as applyCors } from "@/lib/http/cors";
import { requireAuth } from "@/lib/http/authz";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const withCors = (res: NextResponse) => applyCors(req, res);
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.error;

  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  if (id) {
    const trace = await getAgentTrace(id);
    if (!trace) {
      return withCors(NextResponse.json({ error: "Trace not found" }, { status: 404 }));
    }
    return withCors(NextResponse.json({ trace, pipeline: PIPELINE_BLUEPRINT }));
  }

  const limit = Number(searchParams.get("limit") || "30");
  const traces = await listAgentTraces(Number.isFinite(limit) ? limit : 30);
  const provider = await getAiProvider();
  const statuses = await getAiProviderStatuses();
  const ollama = getOllamaConfig();

  return withCors(
    NextResponse.json({
      pipeline: PIPELINE_BLUEPRINT,
      provider,
      providerStatuses: statuses,
      ollama: {
        enabled: ollama.enabled,
        model: ollama.model,
        baseUrl: ollama.baseUrl,
      },
      traces,
    }),
  );
}
