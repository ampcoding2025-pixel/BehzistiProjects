import { NextResponse } from "next/server";
import {
  authCookieName,
  getAuthSession,
  parseSignedCookieValue,
} from "@/lib/sso/auth-session";
import { getSsoConfig, proposedSsoRegistrationLinks, ssoConfigIssues } from "@/lib/sso/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const cfg = getSsoConfig();
  const cookieHeader = req.headers.get("cookie") || "";
  const raw = cookieHeader
    .split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${authCookieName()}=`))
    ?.split("=")
    .slice(1)
    .join("=");

  const sessionId = parseSignedCookieValue(raw);
  const session = sessionId ? await getAuthSession(sessionId) : null;

  let origin = cfg.publicOrigin;
  if (!origin) {
    try {
      origin = new URL(req.url).origin;
    } catch {
      origin = "";
    }
  }

  return NextResponse.json({
    authenticated: Boolean(session),
    user: session?.user ?? null,
    sso: {
      mode: cfg.mode,
      configured: cfg.enabled,
      mock: cfg.mock,
      missing: ssoConfigIssues(cfg),
      loginPath: "/LoginSSO",
      verifyPath: "/VerifySSO",
      mockPath: "/MockSSO",
      registrationLinks: proposedSsoRegistrationLinks(origin || undefined),
      swapHint:
        cfg.mock
          ? "Set SSO_CLIENT_ID + SSO_CLIENT_SECRET and SSO_MOCK=false to use real my.behzisti.gov.ir SSO."
          : null,
    },
  });
}
