import { getEffectiveAccess } from "@/lib/auth/access";
import { forbidden, getSessionUser, unauthorized } from "@/lib/auth/http";
import { ensureActiveTarget } from "@/lib/db/pool";
import { buildYaraneLetterDocx } from "@/lib/lab/yarane-letter-docx";
import { isZihesabApproved } from "@/lib/lab/zihesab-approval";
import { yaraneTransactionWrittenToMain } from "@/lib/lab/yarane-schedule";
import { recordTrxStep, stepAccessDenied } from "@/lib/lab/trx-steps";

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
  const denied = await stepAccessDenied({
    username: user.username,
    role: user.role,
    family: "yarane",
    stepId: "letterSend",
    mode: "read",
  });
  if (denied) return forbidden(denied);
  if (!Number.isFinite(trId) || trId <= 0) {
    return Response.json({ ok: false, message: "trId نامعتبر" }, { status: 400 });
  }
  try {
    const written = await yaraneTransactionWrittenToMain(trId);
    if (!written) {
      return Response.json(
        { ok: false, message: "نامه پس از نوشتن در جدول اصلی و تایید ذی‌حساب ساخته می‌شود" },
        { status: 400 },
      );
    }
    const zihesabApproved = await isZihesabApproved("yarane", trId);
    if (!zihesabApproved) {
      return Response.json(
        { ok: false, message: "ابتدا تایید ذی‌حساب را انجام دهید" },
        { status: 400 },
      );
    }
    await recordTrxStep({
      family: "yarane",
      transactionId: trId,
      stepId: "letterSend",
      kind: "read",
      actionName: "letter",
      actor: user.username,
    });
    const buf = await buildYaraneLetterDocx(trId);
    const filename = `yarane-letter-${trId}.docx`;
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
