import { NextResponse } from "next/server";
import {
  canSeeSettings,
  canSeeTransactions,
  getEffectiveAccess,
} from "@/lib/auth/access";
import { bestPersonName } from "@/lib/auth/db-users";
import { getSessionUser } from "@/lib/auth/http";
import {
  findPanelUser,
  refreshPanelUsersCache,
} from "@/lib/auth/panel-store";
import { isLiveMode } from "@/lib/worker/whitelist";

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, user: null }, { status: 401 });

  // Prefer App DB display name / department over stale session cookie.
  // A wedged App DB request must not hide the signed-in name and logout button.
  let displayName = user.displayName;
  let department = user.department || "";
  try {
    const panel = await Promise.race([
      (async () => {
        await refreshPanelUsersCache();
        return findPanelUser(user.username);
      })(),
      new Promise<undefined>((resolve) =>
        setTimeout(() => resolve(undefined), 3500),
      ),
    ]);
    if (panel) {
      displayName =
        bestPersonName(user.username, panel.displayName, user.displayName) ||
        user.username;
      department = (panel.department || user.department || "").trim();
    }
  } catch {
    /* keep session fields */
  }

  const access = await getEffectiveAccess(user.username, user.role);
  return NextResponse.json({
    ok: true,
    user: {
      username: user.username,
      displayName,
      role: user.role,
      department,
    },
    access: {
      role: access.role,
      allowedSupplyIds: access.allowedSupplyIds,
      allowedMostamariIds: access.allowedMostamariIds,
      canCreate: access.canCreate,
      canApprove: access.canApprove,
      canDownloadDiskette: access.canDownloadDiskette,
      canDownloadDraft: access.canDownloadDraft,
      canObserve: access.canObserve,
      canSeeSettings: canSeeSettings(user.role),
      canSeeTransactions: canSeeTransactions(access),
    },
    workerMode: isLiveMode() ? "LIVE" : "dry-run",
  });
}
