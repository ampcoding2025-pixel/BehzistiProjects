import { NextResponse } from "next/server";
import { canSeeTransactions, getEffectiveAccess } from "@/lib/auth/access";
import { forbidden, getSessionUser, unauthorized } from "@/lib/auth/http";
import { ensureActiveTarget } from "@/lib/db/pool";
import {
  browseMultiSupplyNames,
  browseMultiSupplyPayments,
  browseMultiSupplyPeople,
  parseMultiSupplyPageSize,
} from "@/lib/reports/multi-supply-people";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  const access = await getEffectiveAccess(user.username, user.role);
  if (!canSeeTransactions(access)) {
    return forbidden("مشاهده این گزارش مجاز نیست");
  }

  await ensureActiveTarget();
  const sp = new URL(req.url).searchParams;
  const page = Math.max(1, Number(sp.get("page") || 1) || 1);
  const pageSize = parseMultiSupplyPageSize(sp.get("pageSize"));
  const personId = Number(sp.get("personId") || 0);

  try {
    if (sp.get("view") === "supplies") {
      const result = await browseMultiSupplyNames({
        personId,
        access,
      });
      return NextResponse.json(result);
    }

    if (sp.get("view") === "payments") {
      const result = await browseMultiSupplyPayments({
        personId,
        page,
        pageSize,
        access,
      });
      return NextResponse.json(result);
    }

    const result = await browseMultiSupplyPeople({
      page,
      pageSize,
      nid: sp.get("nid") || "",
      name: sp.get("name") || "",
      access,
    });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { ok: false, message: err instanceof Error ? err.message : String(err) },
      { status: 400 },
    );
  }
}
