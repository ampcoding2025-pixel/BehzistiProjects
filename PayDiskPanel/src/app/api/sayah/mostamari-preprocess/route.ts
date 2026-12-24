import { NextResponse } from "next/server";
import { getSessionUser, unauthorized } from "@/lib/auth/http";
import { ensureActiveTarget, getActiveDbLabel } from "@/lib/db/pool";
import {
  buildMostamariPreprocessReport,
  loadMostamariReviewPeople,
} from "@/lib/sayah/mostamari-sheba-review";
import { loadSavedShebaReview, savePreprocessRows } from "@/lib/sayah/sheba-review-store";
import type { PreprocessReportRow } from "@/lib/sayah/yarane-sheba-review";

export const maxDuration = 300;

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
  try {
    if (action === "load") {
      const saved = await loadSavedShebaReview(trId, "mostamari");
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
      return NextResponse.json({
        ok: true,
        saved,
        message: `${saved.toLocaleString("fa-IR")} ردیف پیش‌پردازش تراکنش مستمری #${trId.toLocaleString("fa-IR")} ذخیره شد`,
      });
    }
    await ensureActiveTarget();
    const people = await loadMostamariReviewPeople(trId);
    const rows = buildMostamariPreprocessReport(people);
    return NextResponse.json({
      ok: true,
      trId,
      centerCount: people.length,
      personCount: people.length,
      mismatchCount: rows.length,
      rows,
      dbLabel: getActiveDbLabel(),
      message:
        people.length === 0
          ? "شخص حقیقی برای این تراکنش پیدا نشد"
          : rows.length
            ? `${rows.length.toLocaleString("fa-IR")} شخص با ایراد ورود داده`
            : "ایراد ورود داده در کد ملی یا شبای اشخاص این تراکنش پیدا نشد",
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
