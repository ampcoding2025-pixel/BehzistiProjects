import { NextResponse } from "next/server";
import { forbidden, getSessionUser, unauthorized } from "@/lib/auth/http";
import {
  catalogTypeOptions,
  enrichTypeRefs,
  readAccessFile,
  removeUserGrant,
  writeAccessFile,
  writeOneUserAccess,
  type UserSupplyAccess,
} from "@/lib/auth/access";
import {
  bestPersonName,
  resolveDbUserDisplayNames,
} from "@/lib/auth/db-users";
import {
  findPanelUser,
  listUserGrants,
} from "@/lib/auth/panel-store";
import {
  listUserStepGrants,
  replaceUserStepGrants,
  type StepGrant,
} from "@/lib/lab/trx-steps";
import { MOSTAMARI_STEP_DEFS, YARANE_STEP_DEFS } from "@/lib/wizard/step-actions";
import type { DiskFamily } from "@/lib/types";

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();

  const url = new URL(req.url);
  const family = (url.searchParams.get("family") || "yarane") as DiskFamily;
  const typeQ = url.searchParams.get("typeQ") || "";
  const forUsername = (url.searchParams.get("username") || "").trim();

  /** One-user hydrate — always from App DB (avoids empty blankRow in UI). */
  if (forUsername) {
    const panel = await findPanelUser(forUsername);
    const typeRefs = enrichTypeRefs(await listUserGrants(forUsername));
    const display =
      bestPersonName(
        forUsername,
        panel?.displayName,
        undefined,
      ) || forUsername;
    return NextResponse.json({
      ok: true,
      canEdit: user.role === "admin",
      canManageAdmins: user.role === "admin",
      user: {
        username: panel?.username || forUsername,
        displayName: display,
        department: (panel?.department || "").trim(),
        dbUserId: null,
        typeRefs,
        canCreate: panel ? !!panel.canCreate : true,
        canApprove: panel ? !!panel.canApprove : true,
        canDownloadDiskette: panel ? panel.canDownloadDiskette !== false : true,
        canDownloadDraft: panel ? !!panel.canDownloadDraft : false,
        canObserve: panel ? !!panel.canObserve : false,
        canCancel: panel ? !!panel.canCancel : false,
        stepGrants: await listUserStepGrants(forUsername).catch(() => []),
        panelRole: panel?.role || "operator",
        isPanelAdmin: panel?.role === "admin",
        isEnabled: panel ? panel.isEnabled !== false : true,
        existsInPanel: !!panel,
      },
      typeOptions: catalogTypeOptions(
        family === "mostamari" ? "mostamari" : "yarane",
        typeQ,
      ),
      family: family === "mostamari" ? "mostamari" : "yarane",
      yaraneSteps: YARANE_STEP_DEFS,
      mostamariSteps: MOSTAMARI_STEP_DEFS,
    });
  }

  const file = await readAccessFile();

  const canEdit = user.role === "admin";

  let users = file.users;
  try {
    const names = await resolveDbUserDisplayNames(
      file.users.map((u) => u.username),
    );
    users = file.users.map((u) => {
      const fromDb = names[u.username.toLowerCase()];
      const person = bestPersonName(u.username, fromDb, u.displayName);
      return {
        ...u,
        displayName: person || u.username,
        department: (u.department || "").trim(),
      };
    });
  } catch {
    // keep file displayName if DB name lookup fails
  }

  return NextResponse.json({
    ok: true,
    canEdit,
    canManageAdmins: user.role === "admin",
    enforced: file.enforced,
    users: users.map((u) => ({
      ...u,
      typeRefs: enrichTypeRefs(u.typeRefs || []),
    })),
    typeOptions: catalogTypeOptions(
      family === "mostamari" ? "mostamari" : "yarane",
      typeQ,
    ),
    family: family === "mostamari" ? "mostamari" : "yarane",
    yaraneSteps: YARANE_STEP_DEFS,
    mostamariSteps: MOSTAMARI_STEP_DEFS,
  });
}

export async function PUT(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  if (user.role !== "admin") {
    return forbidden("فقط ادمین می‌تواند دسترسی را تغییر دهد");
  }

  const body = (await req.json().catch(() => null)) as {
    enforced?: boolean;
    /** When set, only this user is written (preferred — works on any HQ DB). */
    user?: UserSupplyAccess & { stepGrants?: StepGrant[] };
    users?: UserSupplyAccess[];
    /** PayDiskPanel admin role for this user (not HQ IsAdministrator). */
    panelAdmin?: boolean;
    /** Remove one grant from another user, leaving their other access. */
    removeGrant?: { username?: string; family?: string; typeId?: string };
  } | null;

  if (!body) {
    return NextResponse.json({ ok: false, message: "بدنه نامعتبر" }, { status: 400 });
  }

  try {
    const mapUser = (u: UserSupplyAccess) => ({
      username: String(u.username).trim(),
      dbUserId: u.dbUserId ?? null,
      displayName: u.displayName,
      department:
        u.department != null ? String(u.department).trim().slice(0, 100) : "",
      typeRefs: Array.isArray(u.typeRefs) ? u.typeRefs : [],
      canCreate: !!u.canCreate,
      canApprove: !!u.canApprove,
      canDownloadDiskette: u.canDownloadDiskette !== false,
      canDownloadDraft: !!u.canDownloadDraft,
      canObserve: !!u.canObserve,
      canCancel: !!u.canCancel,
    });

    let saved;
    const remove = body.removeGrant;
    if (remove && String(remove.username || "").trim() && String(remove.typeId || "").trim()) {
      saved = await removeUserGrant(
        String(remove.username).trim(),
        remove.family === "mostamari" ? "mostamari" : "yarane",
        String(remove.typeId).trim(),
      );
    } else if (body.user && String(body.user.username || "").trim()) {
      saved = await writeOneUserAccess(
        mapUser(body.user),
        body.enforced !== false,
        { panelAdmin: !!body.panelAdmin },
      );
      if (Array.isArray(body.user.stepGrants)) {
        await replaceUserStepGrants(
          String(body.user.username).trim(),
          body.user.stepGrants.map((grant) => ({
            family: grant.family === "mostamari" ? "mostamari" : "yarane",
            stepId: String(grant.stepId || ""),
          canRead: !!grant.canRead || !!grant.canWrite || !!grant.canCreate || !!grant.canApprove || !!grant.canDownloadDiskette || !!grant.canDownloadDraft || !!grant.canObserve || !!grant.canCancel,
          canWrite: !!grant.canWrite || !!grant.canCreate || !!grant.canApprove || !!grant.canCancel,
          canCreate: !!grant.canCreate,
          canApprove: !!grant.canApprove,
          canDownloadDiskette: !!grant.canDownloadDiskette,
          canDownloadDraft: !!grant.canDownloadDraft,
          canObserve: !!grant.canObserve,
          canCancel: !!grant.canCancel,
        })),
        );
      }
    } else if (Array.isArray(body.users)) {
      const users = body.users
        .filter((u) => String(u.username || "").trim())
        .map(mapUser);
      saved = await writeAccessFile({
        enforced: body.enforced !== false,
        users,
      });
    } else {
      return NextResponse.json(
        { ok: false, message: "بدنه نامعتبر" },
        { status: 400 },
      );
    }

    return NextResponse.json({
      ok: true,
      enforced: saved.enforced,
      users: saved.users,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      {
        ok: false,
        message: message.includes("اتصال")
          ? message
          : `ذخیره دسترسی در دیتابیس پنل ناموفق بود — ${message}`,
      },
      { status: 500 },
    );
  }
}
