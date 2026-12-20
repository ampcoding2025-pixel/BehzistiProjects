import { NextResponse } from "next/server";
import { canSeeTransactions, getEffectiveAccess } from "@/lib/auth/access";
import { forbidden, getSessionUser, unauthorized } from "@/lib/auth/http";
import {
  browseExcludedMultiSupply,
  parseExcludedMultiSupplyFilters,
} from "@/lib/reports/excluded-multi-supply";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  const access = await getEffectiveAccess(user.username, user.role);
  if (!canSeeTransactions(access)) {
    return forbidden("مشاهده افراد حذف‌شده چند محل تأمین مجاز نیست");
  }
  try {
    const sp = new URL(req.url).searchParams;
    const page = Math.max(1, Number(sp.get("page") || 1) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(sp.get("pageSize") || 20) || 20));
    const result = await browseExcludedMultiSupply({
      page,
      pageSize,
      filters: parseExcludedMultiSupplyFilters(sp),
    });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { ok: false, message: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}
