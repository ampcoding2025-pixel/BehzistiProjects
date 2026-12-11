import { NextResponse } from "next/server";
import { getSsoConfig, ssoConfigIssues, proposedSsoRegistrationLinks } from "@/lib/sso/config";
import { buildAuthorizeUrl } from "@/lib/sso/client";
import {
  buildStateCookie,
  newOAuthState,
  rememberOAuthState,
} from "@/lib/sso/auth-session";
import { resolveBrowserOrigin } from "@/lib/sso/origin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Public SSO entry — must NOT require a local app session.
 * Mock mode: relative redirect to /MockSSO (keeps the host the user typed).
 * Real mode: redirects to SSO /connect/authorize.
 */
export async function GET(req: Request) {
  const cfg = getSsoConfig();
  const origin = resolveBrowserOrigin(req);

  if (!cfg.enabled) {
    const links = proposedSsoRegistrationLinks(cfg.publicOrigin || origin);
    return NextResponse.json(
      {
        error: "SSO is not fully configured",
        missing: ssoConfigIssues(cfg),
        introduce_to_sso_team: {
          redirect_uri: links.redirectUri,
          login_sso: links.loginSso,
        },
      },
      { status: 503 },
    );
  }

  const state = newOAuthState();
  await rememberOAuthState(state).catch((err) => {
    console.warn("[LoginSSO] rememberOAuthState failed:", err);
  });
  const url = new URL(req.url);
  const promptRaw = (url.searchParams.get("prompt") || "").trim().toLowerCase();
  const prompt =
    promptRaw === "login" || promptRaw === "none" || promptRaw === "consent"
      ? (promptRaw as "login" | "none" | "consent")
      : undefined;

  // Relative Location for mock — avoids 0.0.0.0 from Next's bind address.
  if (cfg.mock) {
    const location = `/MockSSO?state=${encodeURIComponent(state)}&user=manager`;
    return new NextResponse(null, {
      status: 302,
      headers: {
        Location: location,
        "Set-Cookie": buildStateCookie(state),
        "Cache-Control": "no-store",
      },
    });
  }

  const res = NextResponse.redirect(buildAuthorizeUrl(state, prompt ? { prompt } : undefined), 302);
  res.headers.append("Set-Cookie", buildStateCookie(state));
  res.headers.set("Cache-Control", "no-store");
  return res;
}
