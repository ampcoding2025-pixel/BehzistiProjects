import { NextResponse } from "next/server";
import { getSessionUser, unauthorized, forbidden } from "@/lib/auth/http";
import {
  listStepNotifications,
  markStepNotificationsRead,
  unreadStepNotificationCount,
} from "@/lib/lab/step-notifications";

function targetUsername(
  sessionUsername: string,
  role: string,
  requested: string,
): string | null {
  const wanted = requested.trim();
  if (!wanted || wanted.toLowerCase() === sessionUsername.toLowerCase()) {
    return sessionUsername;
  }
  if (role !== "admin") return null;
  return wanted;
}

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  const url = new URL(req.url);
  const username = targetUsername(
    user.username,
    user.role,
    url.searchParams.get("username") || "",
  );
  if (!username) return forbidden("فقط ادمین می‌تواند اعلان کاربر دیگر را ببیند");
  try {
    const [items, unread] = await Promise.all([
      listStepNotifications(username),
      unreadStepNotificationCount(username),
    ]);
    return NextResponse.json({ ok: true, username, unread, items });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        message: err instanceof Error ? err.message : "خواندن اعلان ناموفق",
        items: [],
        unread: 0,
      },
      { status: 500 },
    );
  }
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  const body = (await req.json().catch(() => ({}))) as {
    username?: string;
    ids?: number[];
  };
  const username = targetUsername(
    user.username,
    user.role,
    String(body.username || ""),
  );
  if (!username) return forbidden("فقط ادمین می‌تواند اعلان کاربر دیگر را بخواند");
  try {
    await markStepNotificationsRead(
      username,
      Array.isArray(body.ids) ? body.ids : undefined,
    );
    const unread = await unreadStepNotificationCount(username);
    return NextResponse.json({ ok: true, unread });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        message: err instanceof Error ? err.message : "ثبت خواندن اعلان ناموفق",
      },
      { status: 500 },
    );
  }
}
