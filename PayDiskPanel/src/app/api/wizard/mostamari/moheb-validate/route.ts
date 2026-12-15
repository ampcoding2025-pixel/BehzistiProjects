import { NextResponse } from "next/server";
import { getSessionUser, unauthorized } from "@/lib/auth/http";

/**
 * Presentation mock — اعتبارسنجی دیسکت مستمری سازمان با سامانه محب.
 * Replace with the real محب webservice when available.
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

  return NextResponse.json({
    ok: true,
    mock: true,
    trId,
    approved: true,
    message: "این دیسکت توسط سامانه محب تایید شده است.",
  });
}
