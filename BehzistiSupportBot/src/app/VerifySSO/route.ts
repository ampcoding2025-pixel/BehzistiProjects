import { NextResponse } from "next/server";
import { getSsoConfig, ssoConfigIssues } from "@/lib/sso/config";
import {
  buildAuthCookie,
  clearStateCookie,
  consumeOAuthState,
  createAuthSession,
  stateCookieName,
} from "@/lib/sso/auth-session";
import { completeSsoLogin } from "@/lib/sso/provider";
import { resolveBrowserOrigin } from "@/lib/sso/origin";
import { writeAudit } from "@/lib/audit/log";
import { findAgentForUser } from "@/lib/operator-authz";
import { getRoutingStore } from "@/lib/routing";
import {
  approveSsoUser,
  upsertSsoDirectoryUser,
} from "@/lib/sso/directory";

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

  // Prefer cookie match; fall back to server-side state (cookie often dropped on IdP round-trip).
  const cookieOk = Boolean(stateCookie && stateCookie === state);
  const serverOk = cookieOk ? false : await consumeOAuthState(state).catch(() => false);
  if (!cookieOk && !serverOk) {
    console.warn("[VerifySSO] invalid_state", {
      hasCookie: Boolean(stateCookie),
      cookieMatch: cookieOk,
    });
    return redirectRelative("/login?error=invalid_state");
  }
  if (cookieOk) {
    void consumeOAuthState(state).catch(() => undefined);
  }

  try {
    const result = await completeSsoLogin(code);
    const session = await createAuthSession(result.user, {
      accessTokenExpiresAt: result.accessTokenExpiresAt,
    });

    let directory = await upsertSsoDirectoryUser(result.user);

    // Existing LiveAgent (pre-provisioned admin/operator) → treat as approved.
    const routing = await getRoutingStore();
    const existingAgent = findAgentForUser(result.user, routing.agents);
    if (
      existingAgent &&
      directory.approvalStatus !== "approved" &&
      directory.approvalStatus !== "rejected"
    ) {
      directory = await approveSsoUser(directory.key, {
        role: existingAgent.role,
        departmentId: existingAgent.departmentId,
        by: "system:existing-agent",
      });
    }

    await writeAudit({
      action: "auth.login",
      actorId: result.user.id,
      actorName: result.user.displayName,
      resourceType: "auth_session",
      resourceId: session.sessionId,
      outcome: "ok",
      meta: {
        mode: result.mode,
        approvalStatus: directory.approvalStatus,
      },
    }).catch(() => undefined);

    let destPath = cfg.postLoginPath?.startsWith("/") ? cfg.postLoginPath : "/knowledge";
    if (directory.approvalStatus === "pending_onboarding") {
      destPath = "/onboarding";
    } else if (directory.approvalStatus === "pending_approval") {
      destPath = "/pending-approval";
    } else if (directory.approvalStatus === "rejected") {
      destPath = "/pending-approval?rejected=1";
    }

    const dest = new URL(destPath, origin);
    dest.searchParams.set("sso", result.mode === "mock" ? "mock" : "ok");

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
