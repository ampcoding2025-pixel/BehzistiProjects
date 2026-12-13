import { NextResponse } from "next/server";
import {
  canSeeSettings,
  canSeeTransactions,
  getEffectiveAccess,
} from "@/lib/auth/access";
import { getSessionUser } from "@/lib/auth/http";
import {
  findPanelUser,
  refreshPanelUsersCache,
} from "@/lib/auth/panel-store";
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

  // Never block nav on app-DB ODBC — refresh in background.
  void refreshPanelUsersCache().catch(() => undefined);

  const panel = await withTimeout(findPanelUser(user.username), 2500, null);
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

  // Cap access lookup so a wedged SQL lock cannot freeze every page shell.
  const access = await withTimeout(
    getEffectiveAccess(user.username, role),
    2500,
    {
      username: user.username,
      role,
      // Fail-open like pre-ACL: unrestricted lists so UI is not stuck blank.
      allowedSupplyIds: null,
      allowedMostamariIds: null,
      canCreate: role === "admin" || role === "operator",
      canApprove: role === "admin" || role === "operator",
    },
  );

  const pending = accessStatus === "pending";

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
          role: access.role,
          allowedSupplyIds: access.allowedSupplyIds,
          allowedMostamariIds: access.allowedMostamariIds,
          canCreate: access.canCreate,
          canApprove: access.canApprove,
          canSeeSettings: canSeeSettings(role),
          canSeeTransactions: canSeeTransactions(access),
        },
    workerMode: isLiveMode() ? "LIVE" : "dry-run",
  });

  // Keep session cookie in sync after admin approve/reject (no re-login needed).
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
