import { NextResponse } from "next/server";
import { forbidden, getSessionUser, unauthorized } from "@/lib/auth/http";
import { upsertPanelUser } from "@/lib/auth/panel-store";
import { canManageAdmins } from "@/lib/auth/users";
import type { UserRole } from "@/lib/types";

/**
 * Create a panel-only login in the local PayDiskPanel database.
 * These users are not looked up in the HQ / 155 user table.
 */
export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  if (!canManageAdmins(user.role)) {
    return forbidden("فقط ادمین می‌تواند کاربر محلی بسازد");
  }

  const body = (await req.json().catch(() => null)) as {
    username?: string;
    displayName?: string;
    password?: string;
    role?: string;
  } | null;

  const username = String(body?.username || "").trim();
  const displayName = String(body?.displayName || "").trim() || username;
  const password = String(body?.password || "");
  const role: UserRole = body?.role === "admin" ? "admin" : "operator";
  if (!username || password.length < 1) {
    return NextResponse.json(
      { ok: false, message: "نام کاربری و رمز لازم است" },
      { status: 400 },
    );
  }

  try {
    await upsertPanelUser(
      {
        username,
        displayName,
        password,
        role,
        localBypass: true,
      },
      {
        actor: user.username,
        isEnabled: true,
        canCreate: true,
        canApprove: role === "admin",
        canDownloadDiskette: true,
        canDownloadDraft: role === "admin",
        canObserve: role === "admin",
        canCancel: role === "admin",
      },
    );
    return NextResponse.json({
      ok: true,
      username,
      displayName,
      role,
      message: `کاربر محلی ${displayName} در دیتابیس پنل ذخیره شد`,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        message: err instanceof Error ? err.message : "ذخیره کاربر محلی ناموفق بود",
      },
      { status: 500 },
    );
  }
}
