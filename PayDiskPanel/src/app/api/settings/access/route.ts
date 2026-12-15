import { NextResponse } from "next/server";
import { forbidden, getSessionUser, unauthorized } from "@/lib/auth/http";
import {
  catalogTypeOptions,
  readAccessFile,
  writeAccessFile,
  writeOneUserAccess,
  type UserSupplyAccess,
} from "@/lib/auth/access";
import {
  bestPersonName,
  resolveDbUserDisplayNames,
} from "@/lib/auth/db-users";
import type { DiskFamily } from "@/lib/types";

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();

  const url = new URL(req.url);
  const family = (url.searchParams.get("family") || "yarane") as DiskFamily;
  const typeQ = url.searchParams.get("typeQ") || "";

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
    users,
    typeOptions: catalogTypeOptions(
      family === "mostamari" ? "mostamari" : "yarane",
      typeQ,
    ),
    family: family === "mostamari" ? "mostamari" : "yarane",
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
    user?: UserSupplyAccess;
    users?: UserSupplyAccess[];
    /** PayDiskPanel admin role for this user (not HQ IsAdministrator). */
    panelAdmin?: boolean;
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
      canObserve: !!u.canObserve,
    });

    let saved;
    if (body.user && String(body.user.username || "").trim()) {
      saved = await writeOneUserAccess(
        mapUser(body.user),
        body.enforced !== false,
        { panelAdmin: !!body.panelAdmin },
      );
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
