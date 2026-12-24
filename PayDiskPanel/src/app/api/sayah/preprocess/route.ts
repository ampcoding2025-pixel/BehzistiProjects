import { NextResponse } from "next/server";
import { getSessionUser, unauthorized } from "@/lib/auth/http";
import { ensureActiveTarget, getActiveDbLabel } from "@/lib/db/pool";
import {
  buildPreprocessReport,
  loadYaraneReviewCenters,
} from "@/lib/sayah/yarane-sheba-review";
import { loadSavedShebaReview, savePreprocessRows } from "@/lib/sayah/sheba-review-store";
import type { PreprocessReportRow } from "@/lib/sayah/yarane-sheba-review";
import { recordTrxStep, refreshTrxStepStatus, stepAccessDenied } from "@/lib/lab/trx-steps";

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  const body = (await req.json().catch(() => null)) as {
    action?: string;
    trId?: number;
    rows?: PreprocessReportRow[];
  } | null;
  const trId = Number(body?.trId || 0);
  if (!trId) {
    return NextResponse.json({ ok: false, message: "trId لازم است" }, { status: 400 });
  }
  const action = String(body?.action || "scan").toLowerCase();
  const denied = await stepAccessDenied({
    username: user.username,
    role: user.role,
    family: "yarane",
    stepId: "shebaPreprocess",
    mode: action === "save" ? "write" : "read",
  });
  if (denied) {
    return NextResponse.json({ ok: false, message: denied }, { status: 403 });
  }
  try {
    if (action === "load") {
      const saved = await loadSavedShebaReview(trId, "yarane");
      await recordTrxStep({
        family: "yarane",
        transactionId: trId,
        stepId: "shebaPreprocess",
        kind: "read",
        actionName: "load",
        actor: user.username,
      });
      return NextResponse.json({
        ok: true,
        trId,
        saved: saved.preprocessSaved,
        rows: saved.preprocessRows,
        mismatchCount: saved.preprocessRows.length,
      });
    }
    if (action === "save") {
      const rows = Array.isArray(body?.rows) ? body.rows : [];
      const saved = await savePreprocessRows({
        trId,
        family: "yarane",
        savedBy: user.username,
        rows,
      });
      await recordTrxStep({
        family: "yarane",
        transactionId: trId,
        stepId: "shebaPreprocess",
        kind: "update",
        actionName: "save",
        actor: user.username,
      });
      await refreshTrxStepStatus("yarane", trId, user.username);
      return NextResponse.json({
        ok: true,
        saved,
        message: `${saved.toLocaleString("fa-IR")} ردیف پیش‌پردازش تراکنش یارانه #${trId.toLocaleString("fa-IR")} ذخیره شد`,
      });
    }
    await ensureActiveTarget();
    await recordTrxStep({
      family: "yarane",
      transactionId: trId,
      stepId: "shebaPreprocess",
      kind: "read",
      actionName: "scan",
      actor: user.username,
    });
    const centers = await loadYaraneReviewCenters(trId);
    const rows = buildPreprocessReport(centers);
    return NextResponse.json({
      ok: true,
      trId,
      centerCount: centers.length,
      mismatchCount: rows.length,
      rows,
      dbLabel: getActiveDbLabel(),
      message:
        centers.length === 0
          ? "هنوز مرکزی برای این تراکنش محاسبه نشده است"
          : rows.length
            ? `${rows.length.toLocaleString("fa-IR")} مرکز با ایراد ورود داده`
            : "ایراد ورود داده در شناسه یا شبای مراکز این تراکنش پیدا نشد",
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        message: err instanceof Error ? err.message : "بررسی پیش‌پردازش ناموفق بود",
      },
      { status: 500 },
    );
  }
}
