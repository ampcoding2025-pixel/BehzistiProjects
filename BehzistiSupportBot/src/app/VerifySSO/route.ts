import { NextResponse } from "next/server";
import { getSsoConfig, ssoConfigIssues } from "@/lib/sso/config";
import {
  buildAuthCookie,
  clearStateCookie,
  createAuthSession,
  stateCookieName,
} from "@/lib/sso/auth-session";
import { completeSsoLogin } from "@/lib/sso/provider";
import { resolveBrowserOrigin } from "@/lib/sso/origin";
import { writeAudit } from "@/lib/audit/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function redirectRelative(path: string, extraHeaders?: string[]): NextResponse {
  const headers = new Headers({
    Location: path,
    "Cache-Control": "no-store",
  });
  for (const h of extraHeaders || []) {
    headers.append("Set-Cookie", h);
  }
  return new NextResponse(null, { status: 302, headers });
}

/**
 * SSO callback (redirect_uri). Must match the URL registered with the SSO team.
 * Works for both mock codes (mock_code_*) and real authorization codes.
 */
export async function GET(req: Request) {
  const cfg = getSsoConfig();
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const error = url.searchParams.get("error");
  const origin = resolveBrowserOrigin(req);

  if (error) {
    return redirectRelative(`/login?error=${encodeURIComponent(error)}`);
  }

  if (!cfg.enabled) {
    return NextResponse.json(
      { error: "SSO is not fully configured", missing: ssoConfigIssues(cfg) },
      { status: 503 },
    );
  }

  if (!code || !state) {
    return redirectRelative("/login?error=missing_code_or_state");
  }

  const cookieHeader = req.headers.get("cookie") || "";
  const stateCookie = cookieHeader
    .split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${stateCookieName()}=`))
    ?.split("=")
    .slice(1)
    .join("=");

  if (!stateCookie || stateCookie !== state) {
    return redirectRelative("/login?error=invalid_state");
  }

  try {
    const result = await completeSsoLogin(code);
    const session = await createAuthSession(result.user, {
      accessTokenExpiresAt: result.accessTokenExpiresAt,
    });

    await writeAudit({
      action: "auth.login",
      actorId: result.user.id,
      actorName: result.user.displayName,
      resourceType: "auth_session",
      resourceId: session.sessionId,
      outcome: "ok",
      meta: { mode: result.mode },
    }).catch(() => undefined);

    const destPath = cfg.postLoginPath?.startsWith("/") ? cfg.postLoginPath : "/";
    const dest = new URL(destPath, origin);
    dest.searchParams.set("sso", result.mode === "mock" ? "mock" : "ok");

    // Prefer relative redirect when same host path is enough
    const relative = `${dest.pathname}${dest.search}`;
    return redirectRelative(relative, [
      buildAuthCookie(session.sessionId),
      clearStateCookie(),
    ]);
  } catch (err) {
    console.error("[VerifySSO]", err);
    const message = err instanceof Error ? err.message : "sso_callback_failed";
    await writeAudit({
      action: "auth.login",
      outcome: "error",
      detail: message.slice(0, 180),
    }).catch(() => undefined);
    return redirectRelative(`/login?error=${encodeURIComponent(message.slice(0, 180))}`);
  }
}
