import { NextResponse } from "next/server";
import { getSessionUser, unauthorized } from "@/lib/auth/http";
import { ensureActiveTarget } from "@/lib/db/pool";
import { isSayahTatbighConfigured } from "@/lib/sayah/tatbigh";
import {
  loadYaraneReviewCenters,
  loadYaraneReviewCentersByIds,
  reviewCenterBatch,
  summarizeReview,
  type SayahReviewRow,
} from "@/lib/sayah/yarane-sheba-review";
import { loadSavedShebaReview, saveSayahMismatchRows } from "@/lib/sayah/sheba-review-store";
import { recordTrxStep, refreshTrxStepStatus, stepAccessDenied } from "@/lib/lab/trx-steps";

export const maxDuration = 300;

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  const body = (await req.json().catch(() => null)) as {
    action?: string;
    trId?: number;
    offset?: number;
    limit?: number;
    rows?: SayahReviewRow[];
    ids?: string[];
  } | null;
  const trId = Number(body?.trId || 0);
  if (!trId) {
    return NextResponse.json({ ok: false, message: "trId لازم است" }, { status: 400 });
  }
  const action = String(body?.action || "batch").toLowerCase();
  const denied = await stepAccessDenied({
    username: user.username,
    role: user.role,
    family: "yarane",
    stepId: "sayahMatch",
    mode: action === "load" || action === "count" ? "read" : "write",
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
        stepId: "sayahMatch",
        kind: "read",
        actionName: "load",
        actor: user.username,
      });
      return NextResponse.json({
        ok: true,
        trId,
        saved: saved.sayahSaved,
        preprocessSaved: saved.preprocessSaved,
        stayedCount: saved.stayedCount,
        gateOk: saved.sayahSaved && saved.stayedCount === 0,
        rows: saved.sayahRows,
      });
    }
    if (action === "count") {
      await ensureActiveTarget();
      const centers = await loadYaraneReviewCenters(trId);
      return NextResponse.json({
        ok: true,
        trId,
        centerCount: centers.length,
      });
    }
    if (action === "save") {
      const rows = Array.isArray(body?.rows) ? body.rows : [];
      const saved = await saveSayahMismatchRows({
        trId,
        family: "yarane",
        savedBy: user.username,
        rows,
      });
      await recordTrxStep({
        family: "yarane",
        transactionId: trId,
        stepId: "sayahMatch",
        kind: "update",
        actionName: "save",
        actor: user.username,
      });
      await refreshTrxStepStatus("yarane", trId, user.username);
      return NextResponse.json({
        ok: true,
        saved,
        message: `${saved.toLocaleString("fa-IR")} یافته سیاح تراکنش یارانه #${trId.toLocaleString("fa-IR")} ذخیره شد`,
      });
    }
    if (action === "batch" || !action || action === "retry") {
      const offset = Math.max(0, Math.floor(Number(body?.offset) || 0));
      if (action === "retry" || offset === 0) {
        await recordTrxStep({
          family: "yarane",
          transactionId: trId,
          stepId: "sayahMatch",
          kind: "update",
          actionName: action === "retry" ? "retry" : "batch",
          actor: user.username,
        });
      }
    }
    if (action === "retry") {
      if (!isSayahTatbighConfigured()) {
        return NextResponse.json(
          { ok: false, message: "سرویس سیاح پیکربندی نشده است" },
          { status: 503 },
        );
      }
      await ensureActiveTarget();
      const ids = Array.isArray(body?.ids) ? body.ids.map((id) => String(id)) : [];
      const centers = await loadYaraneReviewCentersByIds(trId, ids);
      const rows = await reviewCenterBatch(centers);
      return NextResponse.json({
        ok: true,
        trId,
        checked: centers.length,
        rows,
      });
    }
    if (!isSayahTatbighConfigured()) {
      return NextResponse.json(
        { ok: false, message: "سرویس سیاح پیکربندی نشده است" },
        { status: 503 },
      );
    }
    await ensureActiveTarget();
    const centers = await loadYaraneReviewCenters(trId);
    const offset = Math.max(0, Math.floor(Number(body?.offset) || 0));
    const limit = Math.min(20, Math.max(1, Math.floor(Number(body?.limit) || 10)));
    const slice = centers.slice(offset, offset + limit);
    const rows = await reviewCenterBatch(slice);
    const nextOffset = offset + slice.length;
    return NextResponse.json({
      ok: true,
      trId,
      offset,
      nextOffset,
      done: nextOffset >= centers.length,
      centerCount: centers.length,
      checked: slice.length,
      rows,
      summary: summarizeReview(centers, rows),
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        message: err instanceof Error ? err.message : "تطبیق سیاح ناموفق بود",
      },
      { status: 500 },
    );
  }
}
