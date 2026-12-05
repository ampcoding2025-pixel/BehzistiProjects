import { NextResponse } from "next/server";
import {
  authCookieName,
  getAuthSession,
  parseSignedCookieValue,
} from "@/lib/sso/auth-session";
import type { AuthSessionRecord } from "@/lib/sso/types";
import { withCors } from "./cors";

function authRequired(): boolean {
  const required = (process.env.AUTH_REQUIRED || "true").trim().toLowerCase();
  return !(required === "0" || required === "false" || required === "no");
}

async function readSession(req: Request): Promise<AuthSessionRecord | null> {
  const cookieHeader = req.headers.get("cookie") || "";
  const raw = cookieHeader
    .split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${authCookieName()}=`))
    ?.split("=")
    .slice(1)
    .join("=");
  const sessionId = parseSignedCookieValue(raw);
  if (!sessionId) return null;
  return getAuthSession(sessionId);
}

/**
 * Require a signed local auth session (from mock or real SSO).
 * Set AUTH_REQUIRED=false to bypass during early local wiring.
 */
export async function requireAuth(
  req: Request,
): Promise<
  | { ok: true; session: AuthSessionRecord | null; bypassed: boolean }
  | { ok: false; error: NextResponse }
> {
  const session = await readSession(req);
  if (session) return { ok: true, session, bypassed: false };

  if (!authRequired()) return { ok: true, session: null, bypassed: true };

  return {
    ok: false,
    error: withCors(
      req,
      NextResponse.json(
        { error: "احراز هویت لازم است", loginPath: "/LoginSSO" },
        { status: 401 },
      ),
    ),
  };
}

/** Soft read of current user; never 401. */
export async function getOptionalAuth(req: Request): Promise<AuthSessionRecord | null> {
  return readSession(req);
}
