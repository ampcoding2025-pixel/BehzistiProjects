import { NextResponse } from "next/server";
import {
  assertProviderAllowed,
  getAiProvider,
  getAiProviderStatuses,
  setAiProvider,
} from "@/lib/ai-provider";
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
  try {
    const [provider, statuses] = await Promise.all([
      getAiProvider(),
      getAiProviderStatuses(),
    ]);
    return withCors(
      NextResponse.json(
        { provider, statuses },
        { headers: { "Cache-Control": "no-store" } },
      ),
    );
  } catch (error) {
    console.error("[AI provider settings]", error);
    return withCors(
      NextResponse.json(
        { error: "Could not load AI provider settings." },
        { status: 500, headers: { "Cache-Control": "no-store" } },
      ),
    );
  }
}

export async function POST(req: Request) {
  const withCors = (res: NextResponse) => applyCors(req, res);
  const gate = await requireSettingsPermission(req, "manageSettings");
  if (!gate.ok) return gate.error;
  try {
    const body: unknown = await req.json();
    const provider =
      typeof body === "object" && body !== null && "provider" in body
        ? body.provider
        : undefined;
    if (provider !== "ollama" && provider !== "openai" && provider !== "copilot") {
      return withCors(
        NextResponse.json({ error: "Select a valid AI provider." }, { status: 400 }),
      );
    }

    try {
      assertProviderAllowed(provider);
    } catch (err) {
      return withCors(
        NextResponse.json(
          { error: err instanceof Error ? err.message : "Provider not allowed" },
          { status: 403 },
        ),
      );
    }

    await setAiProvider(provider);
    const statuses = await getAiProviderStatuses();
    return withCors(
      NextResponse.json(
        { provider, statuses },
        { headers: { "Cache-Control": "no-store" } },
      ),
    );
  } catch (error) {
    console.error("[AI provider settings]", error);
    return withCors(
      NextResponse.json(
        { error: "Could not save AI provider settings." },
        { status: 500, headers: { "Cache-Control": "no-store" } },
      ),
    );
  }
}
