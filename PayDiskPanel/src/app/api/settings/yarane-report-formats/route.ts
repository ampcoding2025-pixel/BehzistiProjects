import { NextResponse } from "next/server";
import { forbidden, getSessionUser, unauthorized } from "@/lib/auth/http";
import {
  loadYaraneCenterReportFormats,
  saveYaraneCenterReportFormats,
  type YaraneCenterReportFormat,
} from "@/lib/yarane/center-report-formats";

export const runtime = "nodejs";

export async function GET() {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  if (user.role !== "admin") return forbidden("فقط ادمین");
  try {
    const data = await loadYaraneCenterReportFormats();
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
    formats?: YaraneCenterReportFormat[];
  } | null;
  if (!body || !Array.isArray(body.formats)) {
    return NextResponse.json(
      { ok: false, message: "formats نامعتبر" },
      { status: 400 },
    );
  }
  try {
    const data = await saveYaraneCenterReportFormats(
      body.formats,
      user.username,
    );
    return NextResponse.json({
      ok: true,
      ...data,
      message: "فرمت گزارش مراکز ذخیره شد",
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, message: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}
