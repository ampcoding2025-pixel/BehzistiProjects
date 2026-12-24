import { NextResponse } from "next/server";
import { getOllamaConfig, isOllamaReady } from "@/lib/ollama";
import { corsPreflight, withCors as applyCors } from "@/lib/http/cors";
import { requireSettingsPermission } from "@/lib/http/require-settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function OPTIONS(req: Request) {
  return corsPreflight(req);
}

export async function GET(req: Request) {
  const withCors = (res: NextResponse) => applyCors(req, res);
  const gate = await requireSettingsPermission(req, "manageSettings");
  if (!gate.ok) return gate.error;

  const config = getOllamaConfig();
  const status = await isOllamaReady(config);
  return withCors(
    NextResponse.json({
      enabled: config.enabled,
      baseUrl: config.baseUrl,
      model: config.model,
      ready: status.ok,
      installedModels: status.models,
      error: status.error ?? null,
    }),
  );
}
