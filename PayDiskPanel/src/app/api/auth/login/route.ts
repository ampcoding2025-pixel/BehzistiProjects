import { NextResponse } from "next/server";
import {
  authenticateDbUser,
  bestPersonName,
} from "@/lib/auth/db-users";
import {
  findAllowlistEntry,
  findUser,
  isLoginAllowed,
  normalizeLoginId,
} from "@/lib/auth/users";
import { encodeSession, SESSION_COOKIE } from "@/lib/auth/session";
import { DB_TARGET_COOKIE } from "@/lib/db/config";
import { clientInfoFromRequest } from "@/lib/auth/client-info";
import {
  recordLoginEvent,
  refreshPanelUsersCache,
  verifyPanelLocalPassword,
} from "@/lib/auth/panel-store";

const NO_ACCESS_FA = "شما حق دسترسی ندارید";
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

  // Never block HTTP login on App DB (often unreachable off lab VPN).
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

  // Hydrate allowlist briefly; fall back to DEFAULT_USERS if App DB hangs.
  await withTimeout(refreshPanelUsersCache(), 2000);

  // Strict allowlist: unknown usernames never reach DB auth.
  if (!isLoginAllowed(username)) {
    audit({
      username,
      outcome: "not_allowlisted",
      client,
    });
    return NextResponse.json(
      { ok: false, message: NO_ACCESS_FA },
      { status: 403 },
    );
  }

  // Prefer hashed/encrypted password in app DB; sync findUser as fallback.
  let user =
    (await withTimeout(verifyPanelLocalPassword(username, password), 2000)) ||
    findUser(username, password);

  if (!user) {
    const entry = findAllowlistEntry(username);
    // Local-bypass accounts must not fall through to DB with wrong password
    // and accidentally succeed if a same-named DB user exists.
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

    try {
      const db = await withTimeout(
        authenticateDbUser(username, password),
        8000,
      );
      if (db) {
        user = {
          username: db.username,
          password: "",
          displayName:
            bestPersonName(db.username, db.displayName, entry?.displayName) ||
            db.username,
          role: entry?.role || db.role,
          department: entry?.department || db.department || undefined,
        };
      }
    } catch {
      audit({
        username,
        outcome: "db_unreachable",
        client,
      });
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

  const entry = findAllowlistEntry(user.username);
  const displayName =
    bestPersonName(user.username, user.displayName, entry?.displayName) ||
    user.username;
  const department =
    (user as { department?: string }).department ||
    entry?.department ||
    undefined;

  const token = await encodeSession({
    username: user.username,
    displayName,
    role: user.role,
    department,
  });

  audit({
    username: user.username,
    outcome: "success",
    client,
    detail: { role: user.role },
  });

  const res = NextResponse.json({
    ok: true,
    user: {
      username: user.username,
      displayName,
      role: user.role,
      department: department || "",
    },
  });
  // Secure cookies are dropped by browsers on plain HTTP (LAN deploy).
  // Prefer explicit env; otherwise detect HTTPS from the request / proxy.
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
  // Every login starts on 155. Only an admin can switch after that.
  res.cookies.set(DB_TARGET_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps,
    path: "/",
    maxAge: 0,
  });
  return res;
}
