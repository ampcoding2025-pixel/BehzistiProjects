import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/http/authz";
import { withCors } from "@/lib/http/cors";
import {
  buildOperatorContext,
  hasPermission,
  type OperatorContext,
} from "@/lib/operator-authz";
import { getRoutingStore } from "@/lib/routing";
import type { AuthSessionRecord } from "@/lib/sso/types";
import type { AccessPermission } from "@/lib/types";

/**
 * SSO + linked LiveAgent + permission for settings/admin APIs
 * (AI provider, Didban connections, Ollama status, …).
 */
export async function requireSettingsPermission(
  req: Request,
  permission: AccessPermission = "manageSettings",
): Promise<
  | {
      ok: true;
      session: AuthSessionRecord | null;
      bypassed: boolean;
      op: OperatorContext;
    }
  | { ok: false; error: NextResponse }
> {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth;

  const routing = await getRoutingStore();
  const op = buildOperatorContext(auth, routing.agents);

  if (!op.bypassed && !op.agent) {
    return {
      ok: false,
      error: withCors(
        req,
        NextResponse.json(
          { error: "حساب شما به کارشناس پشتیبانی متصل نیست" },
          { status: 403 },
        ),
      ),
    };
  }

  if (!hasPermission(op, permission)) {
    return {
      ok: false,
      error: withCors(
        req,
        NextResponse.json(
          { error: `مجوز ${permission} ندارید` },
          { status: 403 },
        ),
      ),
    };
  }

  return {
    ok: true,
    session: auth.session,
    bypassed: auth.bypassed,
    op,
  };
}
