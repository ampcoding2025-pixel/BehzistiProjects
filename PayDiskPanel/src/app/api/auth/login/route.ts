import { NextResponse } from "next/server";
import { authenticateDbUser } from "@/lib/auth/db-users";
import {
  findAllowlistEntry,
  findUser,
  isLoginAllowed,
  normalizeLoginId,
} from "@/lib/auth/users";
import { encodeSession, SESSION_COOKIE } from "@/lib/auth/session";
import { clientInfoFromRequest } from "@/lib/auth/client-info";
import {
  recordLoginEvent,
  refreshPanelUsersCache,
  verifyPanelLocalPassword,
} from "@/lib/auth/panel-store";

const NO_ACCESS_FA = "شما حق دسترسی ندارید";
const BAD_CREDS_FA = "نام کاربری یا رمز عبور نادرست است";

export async function POST(req: Request) {
  const client = clientInfoFromRequest(req);
  const body = (await req.json().catch(() => null)) as {
    username?: string;
    password?: string;
  } | null;

  if (!body?.username || !body?.password) {
    await recordLoginEvent({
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

  // Hydrate allowlist from PayDiskPanel DB before checks.
  await refreshPanelUsersCache().catch(() => undefined);

  // Strict allowlist: unknown usernames never reach DB auth.
  if (!isLoginAllowed(username)) {
    await recordLoginEvent({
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
    (await verifyPanelLocalPassword(username, password).catch(() => undefined)) ||
    findUser(username, password);

  if (!user) {
    const entry = findAllowlistEntry(username);
    // Local-bypass accounts must not fall through to DB with wrong password
    // and accidentally succeed if a same-named DB user exists.
    if (entry?.localBypass) {
      await recordLoginEvent({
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
      const db = await authenticateDbUser(username, password);
      if (db) {
        user = {
          username: db.username,
          password: "",
          displayName: entry?.displayName || db.displayName,
          role: entry?.role || db.role,
        };
      }
    } catch {
      await recordLoginEvent({
        username,
        outcome: "db_unreachable",
        client,
      });
    }
  }

  if (!user) {
    await recordLoginEvent({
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

  const token = await encodeSession({
    username: user.username,
    displayName: user.displayName,
    role: user.role,
  });

  await recordLoginEvent({
    username: user.username,
    outcome: "success",
    client,
    detail: { role: user.role },
  });

  const res = NextResponse.json({
    ok: true,
    user: {
      username: user.username,
      displayName: user.displayName,
      role: user.role,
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
  return res;
}
