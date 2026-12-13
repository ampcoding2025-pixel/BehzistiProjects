import { NextResponse } from "next/server";

/**
 * Public login-page options (no secrets).
 * Armaghan is a separate app — button opens its Diskette URL.
 */
export async function GET() {
  // Prefer dedicated login URL; do NOT fall back to DISKETTE_BASE (file host → 404).
  const armaghanLoginUrl =
    process.env.PAYDISK_ARMAGHAN_LOGIN_URL?.trim() ||
    "http://10.1.0.10";

  return NextResponse.json({
    ok: true,
    modes: [
      {
        id: "diskette",
        labelFa: "ورود دیسکت (کاربر HQ)",
        descriptionFa:
          "ورود با نام کاربری و رمز دیتابیس ۱۵۵/۱۵۷ یا حساب محلی پنل — در صورت نبودن در پنل، ثبت و انتظار تأیید",
      },
      {
        id: "armaghan",
        labelFa: "ورود به ارمغان",
        descriptionFa: "باز کردن سامانه ارمغان / دیسکت ارمغان در زبانه جدید",
        url: armaghanLoginUrl,
        enabled: true,
      },
    ],
    armaghanLoginUrl,
  });
}
