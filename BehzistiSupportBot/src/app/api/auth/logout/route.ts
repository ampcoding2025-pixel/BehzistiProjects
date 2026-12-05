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

export async function POST(req: Request) {
  const cfg = getSsoConfig();
  const body = (await req.json().catch(() => ({}))) as { federated?: boolean };
  await clearSessionFromRequest(req, Boolean(body.federated));

  const res = NextResponse.json({
    ok: true,
    federatedLogoutUrl: body.federated && cfg.enabled ? ssoLogoutUrl() : null,
  });
  res.headers.append("Set-Cookie", clearAuthCookie());
  return res;
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const federated = url.searchParams.get("federated") === "1";
  const cfg = getSsoConfig();
  await clearSessionFromRequest(req, federated);

  if (federated && cfg.enabled && !cfg.mock) {
    const res = NextResponse.redirect(ssoLogoutUrl(), 302);
    res.headers.append("Set-Cookie", clearAuthCookie());
    return res;
  }

  return new NextResponse(null, {
    status: 302,
    headers: {
      Location: "/login",
      "Set-Cookie": clearAuthCookie(),
      "Cache-Control": "no-store",
    },
  });
}
