import { NextResponse } from "next/server";
import { getSessionUser, unauthorized } from "@/lib/auth/http";
import {
  bestPersonName,
  lookupDbUsersByUsernames,
} from "@/lib/auth/db-users";
import { loadUsers } from "@/lib/auth/users";
import { refreshPanelUsersCache } from "@/lib/auth/panel-store";

export async function GET() {
  const user = await getSessionUser();
  if (!user) return unauthorized();

  try {
    // Always re-read PanelUser from App DB — sync cache often stays on DEFAULT_USERS
    // when NSSM failed App DB earlier, so granted users (e.g. farajolah) were missing.
    await Promise.race([
      refreshPanelUsersCache().then(() => true),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 6000)),
    ]);

    const allowlist = loadUsers();
    let dbHits: Awaited<ReturnType<typeof lookupDbUsersByUsernames>> = {};
    try {
      dbHits = await Promise.race([
        lookupDbUsersByUsernames(allowlist.map((u) => u.username)),
        new Promise<typeof dbHits>((resolve) =>
          setTimeout(() => resolve({}), 5000),
        ),
      ]);
    } catch {
      dbHits = {};
    }

    const users = allowlist.map((u) => {
      const key = u.username.toLowerCase();
      const db = dbHits[key];
      const authMode = u.localBypass ? ("local" as const) : ("db" as const);
      return {
        username: u.username,
        displayName:
          bestPersonName(u.username, db?.displayName, u.displayName) ||
          u.username,
        department: (u.department || db?.department || "").trim(),
        role: u.role,
        authMode,
        authModeFa:
          authMode === "local"
            ? "محلی (بدون نیاز به کاربر دیتابیس)"
            : "رمز از دیتابیس ۱۵۵/۱۵۷",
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
          authMode === "local"
            ? true
            : !!(db?.found && db.isEnabled),
      };
    });

    return NextResponse.json({
      ok: true,
      noteFa:
        "کاربران ذخیره‌شده در دیتابیس پنل (PanelUser). کاربران HQ باید در ۱۵۵/۱۵۷ فعال باشند؛ ادمین محلی بدون عضویت در DB مجاز است.",
      users,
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
