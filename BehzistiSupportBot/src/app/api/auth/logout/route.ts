import { NextResponse } from "next/server";
import {
  authCookieName,
  clearAuthCookie,
  destroyAuthSession,
  getAuthSession,
  parseSignedCookieValue,
} from "@/lib/sso/auth-session";
import { ssoLogoutUrl } from "@/lib/sso/client";
import { getSsoConfig } from "@/lib/sso/config";
import { writeAudit } from "@/lib/audit/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function clearSessionFromRequest(req: Request, federated: boolean) {
  const cookieHeader = req.headers.get("cookie") || "";
  const raw = cookieHeader
    .split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${authCookieName()}=`))
    ?.split("=")
    .slice(1)
    .join("=");

  const sessionId = parseSignedCookieValue(raw);
  const existing = sessionId ? await getAuthSession(sessionId) : null;
  if (sessionId) await destroyAuthSession(sessionId).catch(() => undefined);

  await writeAudit({
    action: federated ? "auth.logout.federated" : "auth.logout",
    actorId: existing?.user.id,
    actorName: existing?.user.displayName,
    resourceType: "auth_session",
    resourceId: sessionId || undefined,
    outcome: "ok",
  }).catch(() => undefined);
}

/**
 * Always send the browser back to our login page.
 * IdP logout (when requested) is returned for the client to finish in the background —
 * the org IdP does not reliably honor returnUrl redirects.
 */
export async function POST(req: Request) {
  const cfg = getSsoConfig();
  const body = (await req.json().catch(() => ({}))) as { federated?: boolean };
  const federated = body.federated !== false;
  await clearSessionFromRequest(req, federated);

  const res = NextResponse.json({
    ok: true,
    federatedLogoutUrl: federated && cfg.enabled && !cfg.mock ? ssoLogoutUrl() : null,
  });
  res.headers.append("Set-Cookie", clearAuthCookie());
  return res;
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  // federated=0 skips IdP background logout hint on the login page.
  const federated = url.searchParams.get("federated") !== "0";
  await clearSessionFromRequest(req, federated);

  const dest = federated ? "/login?sso_logout=1" : "/login";
  return new NextResponse(null, {
    status: 302,
    headers: {
      Location: dest,
      "Set-Cookie": clearAuthCookie(),
      "Cache-Control": "no-store",
    },
  });
}
