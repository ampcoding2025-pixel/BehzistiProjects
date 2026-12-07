import { NextResponse } from "next/server";
import {
  canSeeSettings,
  canSeeTransactions,
  getEffectiveAccess,
} from "@/lib/auth/access";
import { getSessionUser } from "@/lib/auth/http";
import { refreshPanelUsersCache } from "@/lib/auth/panel-store";
import { isLiveMode } from "@/lib/worker/whitelist";

function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([
    p.catch(() => fallback),
    new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms)),
  ]);
}

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, user: null }, { status: 401 });

  // Never block nav on app-DB ODBC — refresh in background.
  void refreshPanelUsersCache().catch(() => undefined);

  // Cap access lookup so a wedged SQL lock cannot freeze every page shell.
  const access = await withTimeout(
    getEffectiveAccess(user.username, user.role),
    2500,
    {
      username: user.username,
      role: user.role,
      // Fail-open like pre-ACL: unrestricted lists so UI is not stuck blank.
      allowedSupplyIds: null,
      allowedMostamariIds: null,
      canCreate: user.role === "admin" || user.role === "operator",
      canApprove: user.role === "admin" || user.role === "operator",
    },
  );

  return NextResponse.json({
    ok: true,
    user,
    access: {
      role: access.role,
      allowedSupplyIds: access.allowedSupplyIds,
      allowedMostamariIds: access.allowedMostamariIds,
      canCreate: access.canCreate,
      canApprove: access.canApprove,
      canSeeSettings: canSeeSettings(user.role),
      canSeeTransactions: canSeeTransactions(access),
    },
    workerMode: isLiveMode() ? "LIVE" : "dry-run",
  });
}
