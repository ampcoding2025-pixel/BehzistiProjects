import { NextResponse } from "next/server";
import { forbidden, getSessionUser, unauthorized } from "@/lib/auth/http";
import {
  loadMohebPartSize,
  saveMohebPartSize,
} from "@/lib/lab/moheb-part-size";
import { DISKETTE_PART_SIZE, MOHEB_MAX_ROWS } from "@/lib/lab/diskette-part-size";

export const runtime = "nodejs";

export async function GET() {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  const partSize = await loadMohebPartSize();
  return NextResponse.json({
    ok: true,
    partSize,
    fallback: DISKETTE_PART_SIZE,
    max: MOHEB_MAX_ROWS,
    canChange: user.role === "admin",
  });
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  if (user.role !== "admin") return forbidden("فقط ادمین می‌تواند اندازه پارتیشن محب را تغییر دهد");
  const body = (await req.json().catch(() => null)) as { partSize?: unknown } | null;
  try {
    const partSize = await saveMohebPartSize(body?.partSize, user.username);
    return NextResponse.json({
      ok: true,
      partSize,
      message: `اندازه پیش‌فرض پارتیشن محب ${partSize.toLocaleString("fa-IR")} شد`,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, message: err instanceof Error ? err.message : String(err) },
      { status: 400 },
    );
  }
}
