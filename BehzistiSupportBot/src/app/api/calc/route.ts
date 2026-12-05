import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/http/authz";
import { withCors as applyCors, corsPreflight } from "@/lib/http/cors";
import { executeTool } from "@/lib/tools/gateway";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function OPTIONS(req: Request) {
  return corsPreflight(req);
}

export async function POST(req: Request) {
  const withCors = (res: NextResponse) => applyCors(req, res);
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.error;

  const body = (await req.json()) as {
    op?: string;
    values?: number[];
    denominator?: number;
  };

  const result = await executeTool({
    name: "calc_formula",
    role: "admin",
    actorId: auth.session?.user.id,
    args: {
      op: body.op,
      values: body.values,
      ...(typeof body.denominator === "number" ? { denominator: body.denominator } : {}),
    },
  });

  return withCors(
    NextResponse.json(result, { status: result.ok ? 200 : 400 }),
  );
}
