import { NextResponse } from "next/server";
import { canSeeTransactions, getEffectiveAccess } from "@/lib/auth/access";
import { forbidden, getSessionUser, unauthorized } from "@/lib/auth/http";
import {
  browseShebaReviews,
  parseShebaReviewFilters,
  updateShebaReview,
} from "@/lib/reports/sheba-reviews";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  const access = await getEffectiveAccess(user.username, user.role);
  if (!canSeeTransactions(access)) return forbidden("مشاهده پیش‌پردازش شبا مجاز نیست");
  try {
    const sp = new URL(req.url).searchParams;
    const page = Math.max(1, Number(sp.get("page") || 1) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(sp.get("pageSize") || 10) || 10));
    const result = await browseShebaReviews({
      kind: "preprocess",
      page,
      pageSize,
      filters: parseShebaReviewFilters(sp),
    });
    return NextResponse.json({
      ...result,
      canResolve: user.role === "admin" || access.canApprove || access.canCreate,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, message: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}

export async function PATCH(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  const access = await getEffectiveAccess(user.username, user.role);
  if (!(user.role === "admin" || access.canApprove || access.canCreate)) {
    return forbidden("ثبت تراکنش یا رفع پیش‌پردازش مجاز نیست");
  }
  const body = (await req.json().catch(() => null)) as {
    id?: number;
    transactionId?: number;
    family?: string;
    resolveStatus?: "open" | "resolved";
    resolveNote?: string;
  } | null;
  try {
    const row = await updateShebaReview({
      kind: "preprocess",
      id: Number(body?.id),
      transactionId:
        body?.transactionId == null ? undefined : Number(body.transactionId),
      family: body?.family,
      resolveStatus: body?.resolveStatus,
      resolveNote: body?.resolveNote,
      actor: user.username,
    });
    return NextResponse.json({ ok: true, row });
  } catch (err) {
    return NextResponse.json(
      { ok: false, message: err instanceof Error ? err.message : String(err) },
      { status: 400 },
    );
  }
}
