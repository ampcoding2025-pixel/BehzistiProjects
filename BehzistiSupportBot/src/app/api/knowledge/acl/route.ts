import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/http/authz";
import { withCors as applyCors, corsPreflight } from "@/lib/http/cors";
import {
  getCategoryAclStore,
  saveCategoryAclStore,
  type CategoryAclStore,
} from "@/lib/category-acl";
import { buildOperatorContext, hasPermission } from "@/lib/operator-authz";
import { getRoutingStore } from "@/lib/routing";
import {
  listSsoDirectoryUsers,
  upsertSsoDirectoryUser,
} from "@/lib/sso/directory";
import { syncApprovedUsersIntoRouting } from "@/lib/approved-agent-sync";
import { listAuthSessions } from "@/lib/sso/auth-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function OPTIONS(req: Request) {
  return corsPreflight(req);
}

export async function GET(req: Request) {
  const withCors = (res: NextResponse) => applyCors(req, res);
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.error;
  // Backfill directory from any active SSO sessions (users who already logged in)
  const sessions = await listAuthSessions();
  for (const s of sessions) {
    await upsertSsoDirectoryUser(s.user).catch(() => undefined);
  }

  await syncApprovedUsersIntoRouting().catch(() => undefined);
  const store = await getCategoryAclStore();
  const directory = await listSsoDirectoryUsers();
  const routing = await getRoutingStore();
  const agents = routing.agents.filter((a) => !a.deleted);

  function roleForKey(key: string): string | undefined {
    const n = key.trim().toLowerCase();
    const agent = agents.find(
      (a) =>
        a.id.trim().toLowerCase() === n ||
        (a.email || "").trim().toLowerCase() === n ||
        (a.email || "").split("@")[0]?.toLowerCase() === n,
    );
    return agent?.role;
  }

  return withCors(
    NextResponse.json({
      ...store,
      directory: directory.map((u) => ({
        key: u.key,
        displayName: u.displayName,
        userName: u.userName,
        email: u.email,
        personalCode: u.personalCode,
        lastLoginAt: u.lastLoginAt,
        loginCount: u.loginCount,
        role:
          roleForKey(u.key) ||
          roleForKey(u.userName || "") ||
          u.assignedRole ||
          "viewer",
      })),
    }),
  );
}

export async function POST(req: Request) {
  const withCors = (res: NextResponse) => applyCors(req, res);
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.error;

  const routing = await getRoutingStore();
  const op = buildOperatorContext(auth, routing.agents);
  if (!op.bypassed && !hasPermission(op, "manageSettings") && op.agent?.role !== "admin") {
    return withCors(
      NextResponse.json({ error: "مجوز مدیریت ACL ندارید" }, { status: 403 }),
    );
  }

  const body = (await req.json()) as Partial<CategoryAclStore>;
  const current = await getCategoryAclStore();
  const next: CategoryAclStore = {
    openByDefault: body.openByDefault ?? current.openByDefault,
    users: body.users ?? current.users,
    apps: body.apps ?? current.apps,
    aclEnforced: body.aclEnforced ?? current.aclEnforced ?? {},
  };
  await saveCategoryAclStore(next);
  return withCors(NextResponse.json({ ok: true, store: next }));
}
