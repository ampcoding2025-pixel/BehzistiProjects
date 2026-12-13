import { NextResponse } from "next/server";

/**
 * Public login-page options (no secrets).
 * Armaghan is a separate app — button opens its Diskette URL.
 */
export async function GET() {
  const armaghanLoginUrl =
    process.env.PAYDISK_ARMAGHAN_LOGIN_URL?.trim() ||
    process.env.PAYDISK_ARMAGHAN_DISKETTE_BASE?.trim() ||
    "";

  return NextResponse.json({
    ok: true,
    modes: [
      {
        id: "diskette",
        labelFa: "ورود دیسکت (کاربر HQ)",
        descriptionFa:
          "ورود با نام کاربری و رمز دیتابیس ۱۵۵/۱۵۷ یا حساب محلی پنل",
      },
      {
        id: "armaghan",
        labelFa: "ورود به ارمغان",
        descriptionFa: "باز کردن سامانه ارمغان / دیسکت ارمغان در زبانه جدید",
        url: armaghanLoginUrl || null,
        enabled: !!armaghanLoginUrl,
      },
    ],
    armaghanLoginUrl: armaghanLoginUrl || null,
  });
}
