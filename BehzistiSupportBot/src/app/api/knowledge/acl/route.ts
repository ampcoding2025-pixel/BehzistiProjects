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

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function OPTIONS(req: Request) {
  return corsPreflight(req);
}

export async function GET(req: Request) {
  const withCors = (res: NextResponse) => applyCors(req, res);
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.error;
  const store = await getCategoryAclStore();
  return withCors(NextResponse.json(store));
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
  };
  await saveCategoryAclStore(next);
  return withCors(NextResponse.json({ ok: true, store: next }));
}
