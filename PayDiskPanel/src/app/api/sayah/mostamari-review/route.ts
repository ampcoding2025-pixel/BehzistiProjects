import { NextResponse } from "next/server";
import { getSessionUser, unauthorized } from "@/lib/auth/http";
import { ensureActiveTarget } from "@/lib/db/pool";
import { isSayahTatbighConfigured } from "@/lib/sayah/tatbigh";
import {
  countMostamariReviewPeople,
  loadMostamariReviewPeoplePage,
  reviewMostamariBatch,
} from "@/lib/sayah/mostamari-sheba-review";
import {
  appendSayahMismatchRows,
  clearSayahFindingsForCenters,
  countSayahFindings,
  listFailedSayahCenterIds,
  listSayahFindingsPage,
  loadSavedShebaReview,
  markSayahSavedFromStore,
} from "@/lib/sayah/sheba-review-store";
import {
  loadSayahScanJob,
  resumeMostamariSayahScanIfNeeded,
  startMostamariSayahScan,
  stopMostamariSayahScan,
} from "@/lib/sayah/sayah-scan-job";
import { recordTrxStep, refreshTrxStepStatus, stepAccessDenied } from "@/lib/lab/trx-steps";

export const maxDuration = 300;

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  const body = (await req.json().catch(() => null)) as {
    action?: string;
    trId?: number;
    resume?: boolean;
    page?: number;
    pageSize?: number;
    stayed?: boolean;
    ids?: string[];
  } | null;
  const trId = Number(body?.trId || 0);
  if (!trId) {
    return NextResponse.json({ ok: false, message: "trId لازم است" }, { status: 400 });
  }
  const action = String(body?.action || "status").toLowerCase();
  const denied = await stepAccessDenied({
    username: user.username,
    role: user.role,
    family: "mostamari",
    stepId: "sayahMatch",
    mode: action === "load" || action === "status" || action === "page" ? "read" : "write",
  });
  if (denied) {
    return NextResponse.json({ ok: false, message: denied }, { status: 403 });
  }
  try {
    if (action === "load") {
      await recordTrxStep({
        family: "mostamari",
        transactionId: trId,
        stepId: "sayahMatch",
        kind: "read",
        actionName: "load",
        actor: user.username,
      });
      const saved = await loadSavedShebaReview(trId, "mostamari");
      const counts = await countSayahFindings(trId, "mostamari");
      const job = await resumeMostamariSayahScanIfNeeded(trId);
      const resolved = await listSayahFindingsPage({
        trId,
        family: "mostamari",
        stayed: false,
        page: 1,
        pageSize: 10,
      });
      const stayed = await listSayahFindingsPage({
        trId,
        family: "mostamari",
        stayed: true,
        page: 1,
        pageSize: 10,
      });
      return NextResponse.json({
        ok: true,
        trId,
        saved: saved.sayahSaved,
        preprocessSaved: saved.preprocessSaved,
        stayedCount: counts.stayedCount,
        findingCount: counts.findingCount,
        resolvedCount: counts.resolvedCount,
        failedCount: counts.failedCount,
        gateOk: saved.sayahSaved && counts.stayedCount === 0,
        job,
        resolvedRows: resolved.rows,
        stayedRows: stayed.rows,
        rows: saved.sayahRows,
      });
    }
    if (action === "count") {
      await ensureActiveTarget();
      const personCount = await countMostamariReviewPeople(trId);
      return NextResponse.json({
        ok: true,
        trId,
        centerCount: personCount,
        personCount,
      });
    }
    if (action === "page") {
      const page = await listSayahFindingsPage({
        trId,
        family: "mostamari",
        stayed: !!body?.stayed,
        page: Number(body?.page || 1),
        pageSize: Number(body?.pageSize || 10),
      });
      return NextResponse.json({ ok: true, trId, ...page });
    }
    if (action === "status") {
      const job = await resumeMostamariSayahScanIfNeeded(trId);
      const counts = await countSayahFindings(trId, "mostamari");
      return NextResponse.json({ ok: true, trId, job, ...counts });
    }
    if (action === "start") {
      if (!isSayahTatbighConfigured()) {
        return NextResponse.json(
          { ok: false, message: "سرویس سیاح پیکربندی نشده است" },
          { status: 503 },
        );
      }
      const job = await startMostamariSayahScan({
        trId,
        savedBy: user.username,
        resume: !!body?.resume,
      });
      return NextResponse.json({ ok: true, trId, job });
    }
    if (action === "stop") {
      const job = await stopMostamariSayahScan(trId);
      return NextResponse.json({ ok: true, trId, job });
    }
    if (action === "save") {
      const saved = await markSayahSavedFromStore({
        trId,
        family: "mostamari",
        savedBy: user.username,
      });
      return NextResponse.json({
        ok: true,
        saved: saved.saved,
        stayedCount: saved.stayedCount,
        message: `${saved.saved.toLocaleString("fa-IR")} یافته سیاح تراکنش مستمری #${trId.toLocaleString("fa-IR")} ذخیره شد`,
      });
    }
    if (action === "retry") {
      if (!isSayahTatbighConfigured()) {
        return NextResponse.json(
          { ok: false, message: "سرویس سیاح پیکربندی نشده است" },
          { status: 503 },
        );
      }
      await ensureActiveTarget();
      const requested = Array.isArray(body?.ids) ? body.ids.map((id) => String(id)) : [];
      const ids = requested.length
        ? requested
        : await listFailedSayahCenterIds(trId, "mostamari", 40);
      if (!ids.length) {
        const counts = await countSayahFindings(trId, "mostamari");
        return NextResponse.json({ ok: true, trId, checked: 0, remaining: 0, ...counts });
      }
      await clearSayahFindingsForCenters(trId, "mostamari", ids);
      const people = await loadMostamariReviewPeoplePage(trId, { ids });
      const rows = await reviewMostamariBatch(people);
      if (rows.length) {
        await appendSayahMismatchRows({
          trId,
          family: "mostamari",
          savedBy: user.username,
          rows,
        });
      }
      const counts = await countSayahFindings(trId, "mostamari");
      return NextResponse.json({
        ok: true,
        trId,
        checked: people.length,
        remaining: counts.failedCount,
        ...counts,
      });
    }
    const job = await loadSayahScanJob(trId);
    return NextResponse.json({ ok: true, trId, job });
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
