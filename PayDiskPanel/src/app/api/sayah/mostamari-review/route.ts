import { NextResponse } from "next/server";
import { getSessionUser, unauthorized } from "@/lib/auth/http";
import { ensureActiveTarget } from "@/lib/db/pool";
import { isSayahTatbighConfigured } from "@/lib/sayah/tatbigh";
import {
  loadMostamariReviewPeople,
  reviewMostamariBatch,
  summarizeMostamariReview,
} from "@/lib/sayah/mostamari-sheba-review";
import { saveSayahMismatchRows } from "@/lib/sayah/sheba-review-store";
import type { SayahReviewRow } from "@/lib/sayah/yarane-sheba-review";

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
  } | null;
  const trId = Number(body?.trId || 0);
  if (!trId) {
    return NextResponse.json({ ok: false, message: "trId لازم است" }, { status: 400 });
  }
  const action = String(body?.action || "batch").toLowerCase();
  try {
    if (action === "save") {
      const rows = Array.isArray(body?.rows) ? body.rows : [];
      const saved = await saveSayahMismatchRows({
        trId,
        savedBy: user.username,
        rows,
      });
      return NextResponse.json({
        ok: true,
        saved,
        message: `${saved.toLocaleString("fa-IR")} یافته سیاح در جدول SayahMismatch ذخیره شد`,
      });
    }
    if (!isSayahTatbighConfigured()) {
      return NextResponse.json(
        { ok: false, message: "سرویس سیاح پیکربندی نشده است" },
        { status: 503 },
      );
    }
    await ensureActiveTarget();
    const people = await loadMostamariReviewPeople(trId);
    const offset = Math.max(0, Math.floor(Number(body?.offset) || 0));
    const limit = Math.min(20, Math.max(1, Math.floor(Number(body?.limit) || 20)));
    const slice = people.slice(offset, offset + limit);
    const rows = await reviewMostamariBatch(slice);
    const nextOffset = offset + slice.length;
    return NextResponse.json({
      ok: true,
      trId,
      offset,
      nextOffset,
      done: nextOffset >= people.length,
      centerCount: people.length,
      personCount: people.length,
      checked: slice.length,
      rows,
      summary: summarizeMostamariReview(people, rows),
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
