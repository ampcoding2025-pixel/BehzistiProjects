import { NextResponse } from "next/server";
import { getSessionUser, unauthorized } from "@/lib/auth/http";

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Presentation mock — ارسال دیسکت مستمری سازمان به هدفمندی.
 * Waits ~5s then returns success. Replace with the real webservice later.
 */
export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();

  let trId = 0;
  try {
    const body = (await req.json()) as { trId?: number };
    trId = Number(body?.trId || 0);
  } catch {
    /* ignore */
  }
  if (!Number.isFinite(trId) || trId <= 0) {
    return NextResponse.json(
      { ok: false, message: "تراکنش نامعتبر است" },
      { status: 400 },
    );
  }

  await sleep(5000);

  return NextResponse.json({
    ok: true,
    mock: true,
    trId,
    message: "ارسال به هدفمندی با موفقیت انجام شد.",
  });
}
