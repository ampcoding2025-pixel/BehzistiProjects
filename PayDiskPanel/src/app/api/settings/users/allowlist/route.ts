import { NextResponse } from "next/server";
import { forbidden, getSessionUser, unauthorized } from "@/lib/auth/http";
import { lookupDbUsersByUsernames, searchDbUsers } from "@/lib/auth/db-users";
import {
  findPanelUser,
  refreshPanelUsersCache,
  upsertPanelUser,
} from "@/lib/auth/panel-store";
import { canManageAdmins, normalizeLoginId } from "@/lib/auth/users";
import type { UserRole } from "@/lib/types";

export async function GET() {
  const user = await getSessionUser();
  if (!user) return unauthorized();

  try {
    const allowlist = await refreshPanelUsersCache();
    const dbHits = await lookupDbUsersByUsernames(
      allowlist.map((u) => u.username),
    );

    const users = allowlist.map((u) => {
      const key = u.username.toLowerCase();
      const db = dbHits[key];
      const authMode = u.localBypass ? ("local" as const) : ("db" as const);
      const accessStatus =
        u.accessStatus === "pending" || u.accessStatus === "rejected"
          ? u.accessStatus
          : "approved";
      return {
        username: u.username,
        displayName: db?.displayName || u.displayName || u.username,
        role: u.role,
        authMode,
        authModeFa:
          authMode === "local"
            ? "محلی (بدون نیاز به کاربر دیتابیس)"
            : "رمز از دیتابیس ۱۵۵/۱۵۷ (دیسکت)",
        accessStatus,
        accessStatusFa:
          accessStatus === "pending"
            ? "در انتظار تأیید"
            : accessStatus === "rejected"
              ? "رد شده"
              : "تأیید شده",
        dbUserId: db?.dbUserId ?? null,
        dbFound: !!db?.found,
        dbEnabled: !!db?.isEnabled,
        dbSource: db?.source ?? null,
        dbSourceFa:
          db?.source === "prod"
            ? "۱۵۵"
            : db?.source === "replica"
              ? "۱۵۷"
              : null,
        canLogin:
          accessStatus !== "approved"
            ? false
            : authMode === "local"
              ? true
              : !!(db?.found && db.isEnabled),
      };
    });

    return NextResponse.json({
      ok: true,
      noteFa:
        "کاربران جدید بعد از ورود در وضعیت «در انتظار تأیید» می‌مانند تا ادمین تأیید کند؛ سپس فقط امکانات اعطاشده را می‌بینند.",
      users,
      pendingCount: users.filter((u) => u.accessStatus === "pending").length,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        message: err instanceof Error ? err.message : String(err),
        users: [],
      },
      { status: 500 },
    );
  }
}

/** POST { username, role?, displayName? } — add HQ/diskette user to panel allowlist. */
export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  if (!canManageAdmins(user.role)) {
    return forbidden("فقط ادمین می‌تواند کاربر دیسکت اضافه کند");
  }

  const body = (await req.json().catch(() => null)) as {
    username?: string;
    role?: UserRole;
    displayName?: string;
  } | null;

  const username = normalizeLoginId(String(body?.username || ""));
  if (!username) {
    return NextResponse.json(
      { ok: false, message: "نام کاربری لازم است" },
      { status: 400 },
    );
  }

  const role: UserRole =
    body?.role === "admin" ||
    body?.role === "operator" ||
    body?.role === "finance_viewer"
      ? body.role
      : "operator";

  try {
    const hits = await searchDbUsers(username, 5);
    const hit =
      hits.find((h) => h.username.toLowerCase() === username.toLowerCase()) ||
      hits[0] ||
      null;

    const existing = await findPanelUser(username);
    await upsertPanelUser(
      {
        username: hit?.username || username,
        password: existing?.password || "",
        displayName:
          (body?.displayName || "").trim() ||
          hit?.displayName ||
          existing?.displayName ||
          username,
        role,
        localBypass: false,
        hqUserId: hit?.username || existing?.hqUserId || username,
      },
      {
        actor: user.username,
        // Admin-added users are approved immediately
        accessStatus: existing?.accessStatus === "pending" ? "approved" : "approved",
      },
    );
    await refreshPanelUsersCache();

    return NextResponse.json({
      ok: true,
      username: hit?.username || username,
      role,
      authMode: "db",
      message: "کاربر به فهرست مجاز دیسکت اضافه شد (ورود با رمز HQ)",
      dbFound: !!hit,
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
