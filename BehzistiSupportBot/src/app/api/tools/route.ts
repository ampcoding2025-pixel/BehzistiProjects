import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/http/authz";
import { withCors as applyCors, corsPreflight } from "@/lib/http/cors";
import { listToolContracts } from "@/lib/tools/registry";
import { executeTool } from "@/lib/tools/gateway";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function OPTIONS(req: Request) {
  return corsPreflight(req);
}

/** List allowlisted tool contracts (P2-02). */
export async function GET(req: Request) {
  const withCors = (res: NextResponse) => applyCors(req, res);
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.error;
  return withCors(NextResponse.json({ tools: listToolContracts() }));
}

/** Execute an allowlisted tool via gateway (P2-03/04). */
export async function POST(req: Request) {
  const withCors = (res: NextResponse) => applyCors(req, res);
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.error;

  const body = (await req.json()) as {
    name?: string;
    args?: Record<string, unknown>;
  };
  if (!body.name) {
    return withCors(NextResponse.json({ error: "name required" }, { status: 400 }));
  }

  const result = await executeTool({
    name: body.name,
    args: body.args || {},
    role: "admin",
    actorId: auth.session?.user.id,
    actorName: auth.session?.user.displayName,
  });

  return withCors(
    NextResponse.json(result, { status: result.ok ? 200 : 400 }),
  );
}
