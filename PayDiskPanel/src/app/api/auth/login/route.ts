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
  findPanelUser,
  recordLoginEvent,
  refreshPanelUsersCache,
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

  await withTimeout(refreshPanelUsersCache(), 2000);

  // 1) Local / allowlisted password
  let user =
    (await withTimeout(verifyPanelLocalPassword(username, password), 2000)) ||
    findUser(username, password);

  let accessStatus: AccessStatus = "approved";
  let role: UserRole = user?.role || "operator";
  let displayName = user?.displayName || username;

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

    // 2) HQ DB auth (155/157) — even if not yet on allowlist
    try {
      const db = await withTimeout(
        authenticateDbUser(username, password),
        8000,
      );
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
      const existing = await withTimeout(findPanelUser(username), 3000);

      if (!existing) {
        // First login → pending until admin approves
        await withTimeout(
          upsertPanelUser(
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
              canCreate: false,
              canApprove: false,
            },
          ),
          5000,
        );
        accessStatus = "pending";
        role = "operator";
      } else {
        accessStatus = existing.accessStatus || "approved";
        role = existing.role || entry?.role || db.role || "operator";
        displayName = existing.displayName || displayName;
        if (!existing.isEnabled || accessStatus === "rejected") {
          audit({
            username,
            outcome: "rejected",
            client,
          });
          return NextResponse.json(
            {
              ok: false,
              message: "دسترسی شما رد یا غیرفعال شده است — با ادمین تماس بگیرید",
            },
            { status: 403 },
          );
        }
      }

      user = {
        username: db.username,
        password: "",
        displayName,
        role,
      };
    } catch {
      audit({
        username,
        outcome: "db_unreachable",
        client,
      });
      return NextResponse.json(
        { ok: false, message: BAD_CREDS_FA },
        { status: 401 },
      );
    }
  } else {
    const panel = await withTimeout(findPanelUser(username), 2000);
    accessStatus = panel?.accessStatus || "approved";
    role = panel?.role || user.role;
    displayName = panel?.displayName || user.displayName;
    if (panel && (!panel.isEnabled || accessStatus === "rejected")) {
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

  const token = await encodeSession({
    username: user.username,
    displayName,
    role,
    accessStatus,
  });

  audit({
    username: user.username,
    outcome: accessStatus === "pending" ? "pending" : "success",
    client,
    detail: { role, accessStatus },
  });

  const res = NextResponse.json({
    ok: true,
    user: {
      username: user.username,
      displayName,
      role,
      accessStatus,
    },
    pending: accessStatus === "pending",
    redirectTo: accessStatus === "pending" ? "/pending-approval" : "/",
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
