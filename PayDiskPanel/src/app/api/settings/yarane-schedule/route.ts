import { NextResponse } from "next/server";
import { forbidden, getSessionUser, unauthorized } from "@/lib/auth/http";
import {
  listCurrentMonthYaraneTxns,
  listYaraneSchedule,
  saveYaraneNextStart,
} from "@/lib/lab/yarane-schedule";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  if (user.role !== "admin") return forbidden("فقط ادمین");
  const url = new URL(req.url);
  const view = (url.searchParams.get("view") || "month").trim();
  try {
    if (view === "schedule") {
      const rows = await listYaraneSchedule();
      return NextResponse.json({ ok: true, rows });
    }
    const from = (url.searchParams.get("from") || "").trim();
    const to = (url.searchParams.get("to") || "").trim();
    const data = await listCurrentMonthYaraneTxns({
      from: from || undefined,
      to: to || undefined,
    });
    return NextResponse.json({ ok: true, ...data });
  } catch (err) {
    return NextResponse.json(
      { ok: false, message: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}

export async function PUT(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  if (user.role !== "admin") return forbidden("فقط ادمین");
  const body = (await req.json().catch(() => null)) as {
    supplyLocationId?: number;
    nextStartDate?: string;
  } | null;
  try {
    const row = await saveYaraneNextStart({
      supplyLocationId: Number(body?.supplyLocationId),
      nextStartDate: String(body?.nextStartDate || ""),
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
