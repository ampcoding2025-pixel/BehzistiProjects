import { NextResponse } from "next/server";
import { listAuditEvents, auditFilePath } from "@/lib/audit/log";
import { requireAuth } from "@/lib/http/authz";
import { withCors as applyCors } from "@/lib/http/cors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const withCors = (res: NextResponse) => applyCors(req, res);
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.error;

  const limit = Number(new URL(req.url).searchParams.get("limit") || "100");
  const events = await listAuditEvents(Number.isFinite(limit) ? limit : 100);
  return withCors(
    NextResponse.json({
      file: auditFilePath(),
      count: events.length,
      events,
    }),
  );
}
