import { NextResponse } from "next/server";
import {
  canSeeSettings,
  canSeeTransactions,
  getEffectiveAccess,
} from "@/lib/auth/access";
import { getSessionUser } from "@/lib/auth/http";
import { findPanelUserLite } from "@/lib/auth/panel-store";
import {
  encodeSession,
  SESSION_COOKIE,
  type AccessStatus,
} from "@/lib/auth/session";
import { isLiveMode } from "@/lib/worker/whitelist";

function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([
    p.catch(() => fallback),
    new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms)),
  ]);
}

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, user: null }, { status: 401 });

  // Single-row status check (not full PanelUser cache) — keeps shell fast after login.
  const panel = await withTimeout(findPanelUserLite(user.username), 1200, null);

  let accessStatus: AccessStatus = user.accessStatus || "approved";
  let role = user.role;
  let displayName = user.displayName;

  if (panel) {
    accessStatus = panel.accessStatus || "approved";
    role = panel.role || role;
    displayName = panel.displayName || displayName;
    if (!panel.isEnabled || accessStatus === "rejected") {
      const res = NextResponse.json(
        {
          ok: false,
          user: null,
          message: "دسترسی شما رد یا غیرفعال شده است",
          rejected: true,
        },
        { status: 403 },
      );
      res.cookies.set(SESSION_COOKIE, "", {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 0,
      });
      return res;
    }
  }

  const pending = accessStatus === "pending";

  // Pending users: skip ACL lookup entirely.
  const access = pending
    ? null
    : await withTimeout(
        getEffectiveAccess(user.username, role),
        1500,
        {
          username: user.username,
          role,
          allowedSupplyIds: null,
          allowedMostamariIds: null,
          canCreate:
            panel?.canCreate ??
            (role === "admin" || role === "operator"),
          canApprove:
            panel?.canApprove ??
            (role === "admin" || role === "operator"),
        },
      );

  const res = NextResponse.json({
    ok: true,
    user: {
      username: user.username,
      displayName,
      role,
      accessStatus,
    },
    pending,
    access: pending
      ? {
          role,
          allowedSupplyIds: [] as string[],
          allowedMostamariIds: [] as string[],
          canCreate: false,
          canApprove: false,
          canSeeSettings: false,
          canSeeTransactions: false,
        }
      : {
          role: access!.role,
          allowedSupplyIds: access!.allowedSupplyIds,
          allowedMostamariIds: access!.allowedMostamariIds,
          canCreate: access!.canCreate,
          canApprove: access!.canApprove,
          canSeeSettings: canSeeSettings(role),
          canSeeTransactions: canSeeTransactions(access!),
        },
    workerMode: isLiveMode() ? "LIVE" : "dry-run",
  });

  const sessionStale =
    user.accessStatus !== accessStatus ||
    user.role !== role ||
    user.displayName !== displayName;
  if (sessionStale) {
    const token = await encodeSession({
      username: user.username,
      displayName,
      role,
      accessStatus,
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
  }

  return res;
}
