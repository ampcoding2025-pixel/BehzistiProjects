import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/http/authz";
import { withCors as applyCors, corsPreflight } from "@/lib/http/cors";
import { STAT_CATALOG, computeStat } from "@/lib/stats/catalog";
import { executeTool } from "@/lib/tools/gateway";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function OPTIONS(req: Request) {
  return corsPreflight(req);
}

export async function GET(req: Request) {
  const withCors = (res: NextResponse) => applyCors(req, res);
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.error;

  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  if (!id) {
    return withCors(NextResponse.json({ catalog: STAT_CATALOG }));
  }

  try {
    const viaTool = await executeTool({
      name: "stats_query",
      role: "admin",
      actorId: auth.session?.user.id,
      args: { statId: id },
    });
    if (!viaTool.ok) {
      // Isolate tool failure from direct compute fallback for operators
      const direct = await computeStat(id);
      return withCors(
        NextResponse.json({ result: direct, viaTool: false, toolError: viaTool.error }),
      );
    }
    return withCors(NextResponse.json({ result: viaTool.result, viaTool: true }));
  } catch (err) {
    const message = err instanceof Error ? err.message : "STAT_ERROR";
    return withCors(NextResponse.json({ error: message }, { status: 400 }));
  }
}
