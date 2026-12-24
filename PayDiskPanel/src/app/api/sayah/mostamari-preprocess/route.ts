import { NextResponse } from "next/server";
import { getSessionUser, unauthorized } from "@/lib/auth/http";
import { ensureActiveTarget, getActiveDbLabel } from "@/lib/db/pool";
import {
  buildMostamariPreprocessReport,
  countMostamariReviewPeople,
  loadMostamariReviewPeoplePage,
} from "@/lib/sayah/mostamari-sheba-review";
import { loadSavedShebaReview, savePreprocessRows } from "@/lib/sayah/sheba-review-store";
import type { PreprocessReportRow } from "@/lib/sayah/yarane-sheba-review";
import { recordTrxStep, refreshTrxStepStatus, stepAccessDenied } from "@/lib/lab/trx-steps";

export const maxDuration = 300;

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  const body = (await req.json().catch(() => null)) as {
    action?: string;
    trId?: number;
    rows?: PreprocessReportRow[];
    afterPersonId?: number;
    afterSupplyId?: number;
    limit?: number;
  } | null;
  const trId = Number(body?.trId || 0);
  if (!trId) {
    return NextResponse.json({ ok: false, message: "trId لازم است" }, { status: 400 });
  }
  const action = String(body?.action || "scan").toLowerCase();
  const denied = await stepAccessDenied({
    username: user.username,
    role: user.role,
    family: "mostamari",
    stepId: "shebaPreprocess",
    mode: action === "save" ? "write" : "read",
  });
  if (denied) {
    return NextResponse.json({ ok: false, message: denied }, { status: 403 });
  }
  try {
    if (action === "load") {
      const saved = await loadSavedShebaReview(trId, "mostamari");
      await recordTrxStep({
        family: "mostamari",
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
        family: "mostamari",
        savedBy: user.username,
        rows,
      });
      await recordTrxStep({
        family: "mostamari",
        transactionId: trId,
        stepId: "shebaPreprocess",
        kind: "update",
        actionName: "save",
        actor: user.username,
      });
      await refreshTrxStepStatus("mostamari", trId, user.username);
      return NextResponse.json({
        ok: true,
        saved,
        message: `${saved.toLocaleString("fa-IR")} ردیف پیش‌پردازش تراکنش مستمری #${trId.toLocaleString("fa-IR")} ذخیره شد`,
      });
    }
    await ensureActiveTarget();
    if (action === "count") {
      const personCount = await countMostamariReviewPeople(trId);
      return NextResponse.json({ ok: true, trId, personCount, centerCount: personCount });
    }
    const limit = Math.min(400, Math.max(1, Math.floor(Number(body?.limit) || 400)));
    const people = await loadMostamariReviewPeoplePage(trId, {
      afterPersonId: Number(body?.afterPersonId || 0),
      afterSupplyId: Number(body?.afterSupplyId || 0),
      limit,
    });
    const rows = buildMostamariPreprocessReport(people);
    const last = people[people.length - 1];
    return NextResponse.json({
      ok: true,
      trId,
      centerCount: people.length,
      personCount: people.length,
      checked: people.length,
      mismatchCount: rows.length,
      rows,
      nextPersonId: last ? Number(last.personId) || 0 : 0,
      nextSupplyId: last ? Number(last.supplyId) || 0 : 0,
      done: people.length < limit,
      dbLabel: getActiveDbLabel(),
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
