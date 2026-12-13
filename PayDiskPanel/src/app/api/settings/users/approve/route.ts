import { NextResponse } from "next/server";
import { forbidden, getSessionUser, unauthorized } from "@/lib/auth/http";
import {
  refreshPanelUsersCache,
  setPanelUserAccessStatus,
  type AccessStatus,
} from "@/lib/auth/panel-store";
import { canManageAdmins, normalizeLoginId } from "@/lib/auth/users";
import type { UserRole } from "@/lib/types";

/** POST { username, accessStatus: pending|approved|rejected, role? } */
export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  if (!canManageAdmins(user.role)) {
    return forbidden("فقط ادمین می‌تواند دسترسی را تأیید کند");
  }

  const body = (await req.json().catch(() => null)) as {
    username?: string;
    accessStatus?: AccessStatus;
    role?: UserRole;
  } | null;

  const username = normalizeLoginId(String(body?.username || ""));
  const accessStatus = body?.accessStatus;
  if (!username) {
    return NextResponse.json(
      { ok: false, message: "نام کاربری لازم است" },
      { status: 400 },
    );
  }
  if (
    accessStatus !== "approved" &&
    accessStatus !== "pending" &&
    accessStatus !== "rejected"
  ) {
    return NextResponse.json(
      { ok: false, message: "وضعیت دسترسی نامعتبر است" },
      { status: 400 },
    );
  }

  try {
    await setPanelUserAccessStatus(username, accessStatus, {
      actor: user.username,
      role: body?.role,
    });
    await refreshPanelUsersCache();
    return NextResponse.json({
      ok: true,
      username,
      accessStatus,
      message:
        accessStatus === "approved"
          ? "کاربر تأیید شد — اکنون می‌تواند از امکانات اعطاشده استفاده کند"
          : accessStatus === "rejected"
            ? "دسترسی کاربر رد شد"
            : "وضعیت به در انتظار تأیید برگشت",
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        message: err instanceof Error ? err.message : String(err),
      },
      { status: 500 },
    );
  }
}
