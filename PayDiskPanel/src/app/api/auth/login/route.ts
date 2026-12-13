import { NextResponse } from "next/server";
import { authenticateDbUser } from "@/lib/auth/db-users";
import {
  findAllowlistEntry,
  findUser,
  normalizeLoginId,
} from "@/lib/auth/users";
import {
  encodeSession,
  SESSION_COOKIE,
  type AccessStatus,
} from "@/lib/auth/session";
import { clientInfoFromRequest } from "@/lib/auth/client-info";
import {
  findPanelUserLite,
  recordLoginEvent,
  upsertPanelUser,
  verifyPanelLocalPassword,
} from "@/lib/auth/panel-store";
import type { UserRole } from "@/lib/types";

const BAD_CREDS_FA = "نام کاربری یا رمز عبور نادرست است";

function withTimeout<T>(p: Promise<T>, ms: number) {
  return Promise.race<T | undefined>([
    p.catch(() => undefined),
    new Promise<undefined>((resolve) =>
      setTimeout(() => resolve(undefined), ms),
    ),
  ]);
}

export async function POST(req: Request) {
  const client = clientInfoFromRequest(req);
  const body = (await req.json().catch(() => null)) as {
    username?: string;
    password?: string;
  } | null;

  const audit = (opts: Parameters<typeof recordLoginEvent>[0]) => {
    void withTimeout(recordLoginEvent(opts), 1500);
  };

  if (!body?.username || !body?.password) {
    audit({
      username: body?.username ? normalizeLoginId(body.username) : null,
      outcome: "missing_fields",
      client,
    });
    return NextResponse.json(
      { ok: false, message: "نام کاربری و رمز لازم است" },
      { status: 400 },
    );
  }

  const username = normalizeLoginId(body.username);
  const password = body.password.trim();

  let user =
    (await withTimeout(verifyPanelLocalPassword(username, password), 2500)) ||
    findUser(username, password);

  let accessStatus: AccessStatus = "approved";
  let role: UserRole = user?.role || "operator";
  let displayName = user?.displayName || username;
  let newlyRegistered = false;

  if (!user) {
    const entry = findAllowlistEntry(username);
    if (entry?.localBypass) {
      audit({
        username,
        outcome: "bad_password",
        client,
        detail: { mode: "local" },
      });
      return NextResponse.json(
        { ok: false, message: BAD_CREDS_FA },
        { status: 401 },
      );
    }

    // HQ DB auth (155/157)
    let db: Awaited<ReturnType<typeof authenticateDbUser>> = null;
    try {
      db = (await withTimeout(authenticateDbUser(username, password), 10000)) || null;
    } catch (err) {
      audit({
        username,
        outcome: "db_unreachable",
        client,
        detail: {
          mode: "hq",
          err: err instanceof Error ? err.message : String(err),
        },
      });
      return NextResponse.json(
        {
          ok: false,
          message:
            "اتصال به پایگاه کاربر HQ برقرار نشد — دوباره تلاش کنید یا از ورود با ارمغان استفاده کنید",
        },
        { status: 503 },
      );
    }

    if (!db) {
      audit({
        username,
        outcome: "bad_password",
        client,
        detail: { mode: "hq" },
      });
      return NextResponse.json(
        { ok: false, message: BAD_CREDS_FA },
        { status: 401 },
      );
    }

    displayName = entry?.displayName || db.displayName || username;

    // Register in panel if first time — always pending until admin approves.
    let existing = await withTimeout(findPanelUserLite(username), 3000);
    if (!existing) {
      try {
        await upsertPanelUser(
          {
            username: db.username,
            password: "",
            displayName,
            role: "operator",
            localBypass: false,
            hqUserId: db.username,
          },
          {
            actor: "self-login",
            pendingIfNew: true,
            accessStatus: "pending",
            canCreate: false,
            canApprove: false,
          },
        );
        newlyRegistered = true;
        accessStatus = "pending";
        role = "operator";
        existing = await withTimeout(findPanelUserLite(username), 3000);
      } catch (err) {
        audit({
          username,
          outcome: "db_unreachable",
          client,
          detail: {
            mode: "register",
            err: err instanceof Error ? err.message : String(err),
          },
        });
        return NextResponse.json(
          {
            ok: false,
            message:
              "ثبت‌نام اولیه در پنل ناموفق بود — چند لحظه بعد دوباره تلاش کنید",
          },
          { status: 503 },
        );
      }
    }

    if (existing) {
      accessStatus = existing.accessStatus || "approved";
      role = existing.role || entry?.role || db.role || "operator";
      displayName = existing.displayName || displayName;
      if (!existing.isEnabled || accessStatus === "rejected") {
        audit({ username, outcome: "rejected", client });
        return NextResponse.json(
          {
            ok: false,
            message: "دسترسی شما رد یا غیرفعال شده است — با ادمین تماس بگیرید",
          },
          { status: 403 },
        );
      }
    } else {
      accessStatus = "pending";
      role = "operator";
    }

    user = {
      username: db.username,
      password: "",
      displayName,
      role,
    };
  } else {
    const panel = await withTimeout(findPanelUserLite(username), 2500);
    if (!panel) {
      // Local/default user not yet in App DB → register as pending (except seeded admins stay approved via role admin).
      const seedAdmin = user.role === "admin";
      try {
        await upsertPanelUser(
          {
            username: user.username,
            password: user.password || password,
            displayName: user.displayName || username,
            role: user.role,
            localBypass: true,
            hqUserId: user.username,
          },
          {
            actor: "self-login",
            pendingIfNew: !seedAdmin,
            accessStatus: seedAdmin ? "approved" : "pending",
            canCreate: seedAdmin,
            canApprove: seedAdmin,
          },
        );
        newlyRegistered = !seedAdmin;
        accessStatus = seedAdmin ? "approved" : "pending";
      } catch {
        accessStatus = seedAdmin ? "approved" : "pending";
        newlyRegistered = !seedAdmin;
      }
    } else {
      accessStatus = panel.accessStatus || "approved";
      role = panel.role || user.role;
      displayName = panel.displayName || user.displayName;
      if (!panel.isEnabled || accessStatus === "rejected") {
        audit({ username, outcome: "rejected", client });
        return NextResponse.json(
          {
            ok: false,
            message: "دسترسی شما رد یا غیرفعال شده است — با ادمین تماس بگیرید",
          },
          { status: 403 },
        );
      }
    }
  }

  if (!user) {
    audit({
      username,
      outcome: "bad_password",
      client,
      detail: { mode: "hq_or_local" },
    });
    return NextResponse.json(
      { ok: false, message: BAD_CREDS_FA },
      { status: 401 },
    );
  }

  const pending = accessStatus === "pending";
  const token = await encodeSession({
    username: user.username,
    displayName,
    role,
    accessStatus,
  });

  audit({
    username: user.username,
    outcome: pending ? "pending" : "success",
    client,
    detail: { role, accessStatus, newlyRegistered },
  });

  const res = NextResponse.json({
    ok: true,
    user: {
      username: user.username,
      displayName,
      role,
      accessStatus,
    },
    pending,
    registered: newlyRegistered,
    redirectTo: pending ? "/pending-approval" : "/",
    message: newlyRegistered
      ? "حساب شما ثبت شد و در انتظار تأیید ادمین است"
      : undefined,
  });

  const forwardedProto = req.headers.get("x-forwarded-proto");
  const isHttps =
    process.env.PAYDISK_COOKIE_SECURE === "true"
      ? true
      : process.env.PAYDISK_COOKIE_SECURE === "false"
        ? false
        : (forwardedProto || new URL(req.url).protocol.replace(":", "")) ===
          "https";

  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps,
    path: "/",
    maxAge: 60 * 60 * 12,
  });
  return res;
}
