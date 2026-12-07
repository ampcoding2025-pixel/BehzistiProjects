import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/http/authz";
import { withCors as applyCors, corsPreflight } from "@/lib/http/cors";
import {
  completeSsoOnboarding,
  ssoAclKey,
  upsertSsoDirectoryUser,
} from "@/lib/sso/directory";
import { getRoutingStore } from "@/lib/routing";
import { writeAudit } from "@/lib/audit/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function OPTIONS(req: Request) {
  return corsPreflight(req);
}

export async function POST(req: Request) {
  const withCors = (res: NextResponse) => applyCors(req, res);
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.error;
  const user = auth.session?.user;
  if (!user) {
    return withCors(NextResponse.json({ error: "NO_USER" }, { status: 401 }));
  }

  const body = (await req.json()) as { departmentId?: string | null };
  await upsertSsoDirectoryUser(user);
  const routing = await getRoutingStore();
  const deptId = body.departmentId?.trim() || "";
  if (deptId && !routing.departments.some((d) => d.id === deptId)) {
    return withCors(
      NextResponse.json({ error: "DEPARTMENT_NOT_FOUND" }, { status: 400 }),
    );
  }

  const directory = await completeSsoOnboarding(ssoAclKey(user), {
    departmentId: deptId || null,
  });

  await writeAudit({
    action: "auth.onboarding",
    actorId: user.id,
    actorName: user.displayName,
    resourceType: "sso_user",
    resourceId: directory.key,
    outcome: "ok",
    meta: { departmentId: directory.departmentId || null },
  }).catch(() => undefined);

  return withCors(
    NextResponse.json({
      ok: true,
      directory,
      next:
        directory.approvalStatus === "approved"
          ? "/overview"
          : "/pending-approval",
    }),
  );
}
