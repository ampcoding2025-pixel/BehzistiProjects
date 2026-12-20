import { getEffectiveAccess } from "@/lib/auth/access";
import { forbidden, getSessionUser, unauthorized } from "@/lib/auth/http";
import { ensureActiveTarget } from "@/lib/db/pool";
import { buildMostamariLetterDocx } from "@/lib/lab/mostamari-letter-docx";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  const access = await getEffectiveAccess(user.username, user.role);
  if (!access.canApprove && !access.canDownloadDiskette && !access.canDownloadDraft) {
    return forbidden("دانلود نامه برای این کاربر مجاز نیست");
  }
  await ensureActiveTarget();
  const trId = Number(new URL(req.url).searchParams.get("trId") || 0);
  if (!Number.isFinite(trId) || trId <= 0) {
    return Response.json({ ok: false, message: "trId نامعتبر" }, { status: 400 });
  }
  try {
    const buf = await buildMostamariLetterDocx(trId);
    const filename = `mostamari-letter-${trId}.docx`;
    return new Response(new Uint8Array(buf), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return Response.json(
      { ok: false, message: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}
