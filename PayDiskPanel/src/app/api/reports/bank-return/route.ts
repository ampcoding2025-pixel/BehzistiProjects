import { NextResponse } from "next/server";
import {
  forbidden,
  getSessionUser,
  unauthorized,
} from "@/lib/auth/http";
import { getEffectiveAccess } from "@/lib/auth/access";
import {
  BANK_RETURN_PAGE_SIZE,
  browseBankReturn,
  downloadBankReturnDraft,
  listBankReturnMeta,
  parseBankReturnFilters,
} from "@/lib/reports/bank-return";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();

  const sp = new URL(req.url).searchParams;
  const action = (sp.get("action") || "list").trim().toLowerCase();

  try {
    if (action === "meta") {
      const meta = await listBankReturnMeta();
      return NextResponse.json({ ok: true, ...meta });
    }

    if (action === "download" || action === "draft") {
      const access = await getEffectiveAccess(user.username, user.role);
      if (!access.canDownloadDraft) {
        return forbidden("دانلود پیش‌نویس برای این کاربر مجاز نیست");
      }
      const filters = parseBankReturnFilters(sp);
      const { body, filename, rowCount } = await downloadBankReturnDraft({
        filters,
      });
      return new NextResponse(body, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
          "X-Row-Count": String(rowCount),
          "Cache-Control": "no-store",
        },
      });
    }

    const page = Math.max(1, Number(sp.get("page") || 1) || 1);
    const pageSize = Math.min(
      100,
      Math.max(1, Number(sp.get("pageSize") || BANK_RETURN_PAGE_SIZE) || BANK_RETURN_PAGE_SIZE),
    );
    const filters = parseBankReturnFilters(sp);
    const result = await browseBankReturn({ page, pageSize, filters });
    const access = await getEffectiveAccess(user.username, user.role);
    return NextResponse.json({
      ...result,
      canDownloadDraft: !!access.canDownloadDraft,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, message }, { status: 500 });
  }
}
