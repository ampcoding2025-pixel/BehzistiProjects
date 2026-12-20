import { NextResponse } from "next/server";
import { forbidden, getSessionUser, unauthorized } from "@/lib/auth/http";
import {
  listAppSecretsMasked,
  listAppSettings,
  loadPanelUsersFromDb,
  seedSecretsFromEnv,
} from "@/lib/auth/panel-store";

export async function GET() {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  if (user.role !== "admin") return forbidden("فقط ادمین");

  try {
    const [users, secrets, settings] = await Promise.all([
      loadPanelUsersFromDb(),
      listAppSecretsMasked(),
      listAppSettings(),
    ]);
    return NextResponse.json({
      ok: true,
      users: users.map((u) => ({
        username: u.username,
        displayName: u.displayName,
        role: u.role,
        localBypass: !!u.localBypass,
        hqUserId: u.hqUserId || null,
        isEnabled: u.isEnabled,
        canCreate: u.canCreate,
        canApprove: u.canApprove,
        canDownloadDiskette: u.canDownloadDiskette !== false,
        canDownloadDraft: !!u.canDownloadDraft,
        canObserve: !!u.canObserve,
        canCancel: !!u.canCancel,
        hasLocalPassword: !!u.password,
        source: u.source,
      })),
      secrets,
      settings,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        message: err instanceof Error ? err.message : String(err),
      },
      { status: 500 },
    );
  }
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  if (user.role !== "admin") return forbidden("فقط ادمین");

  const body = (await req.json().catch(() => null)) as {
    action?: string;
  } | null;
  if (body?.action === "seed-secrets") {
    const result = await seedSecretsFromEnv(user.username);
    return NextResponse.json({
      ok: true,
      ...result,
      message: `${result.seeded} کلید از env به دیتابیس اضافه شد`,
    });
  }
  return NextResponse.json({ ok: false, message: "action نامعتبر" }, { status: 400 });
}
