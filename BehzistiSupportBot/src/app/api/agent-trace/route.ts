import { NextResponse } from "next/server";
import {
  getAgentTrace,
  listAgentTraces,
  PIPELINE_BLUEPRINT,
} from "@/lib/agent-trace";
import { getAiProvider, getAiProviderStatuses } from "@/lib/ai-provider";
import { getOllamaConfig } from "@/lib/ollama";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  if (id) {
    const trace = await getAgentTrace(id);
    if (!trace) {
      return NextResponse.json({ error: "Trace not found" }, { status: 404 });
    }
    return NextResponse.json({ trace, pipeline: PIPELINE_BLUEPRINT });
  }

  const limit = Number(searchParams.get("limit") || "30");
  const traces = await listAgentTraces(Number.isFinite(limit) ? limit : 30);
  const provider = await getAiProvider();
  const statuses = await getAiProviderStatuses();
  const ollama = getOllamaConfig();

  return NextResponse.json({
    pipeline: PIPELINE_BLUEPRINT,
    provider,
    providerStatuses: statuses,
    ollama: {
      enabled: ollama.enabled,
      model: ollama.model,
      baseUrl: ollama.baseUrl,
    },
    traces,
  });
}
