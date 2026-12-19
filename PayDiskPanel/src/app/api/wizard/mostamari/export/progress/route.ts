import { getSessionUser, unauthorized } from "@/lib/auth/http";
import { readMostamariExportProgress } from "@/lib/lab/mostamari-export-progress";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();

  const id = new URL(req.url).searchParams.get("id") || "";
  const progress = readMostamariExportProgress(id, user.username);
  if (!progress) {
    return Response.json(
      { ok: true, pending: true },
      { status: 202, headers: { "Cache-Control": "no-store" } },
    );
  }

  return Response.json(
    { ok: true, progress },
    { headers: { "Cache-Control": "no-store" } },
  );
}
