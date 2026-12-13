import { NextResponse, type NextRequest } from "next/server";
import { hasValidAuthCookie } from "@/lib/sso/cookie-edge";

const PUBLIC_PATHS = new Set([
  "/login",
  "/guide",
  "/LoginSSO",
  "/VerifySSO",
  "/MockSSO",
  "/dolatman-resume",
]);

/** Authenticated but pre-approval pages (cookie still required). */
const ONBOARD_PATHS = new Set(["/onboarding", "/pending-approval"]);

function authRequired(): boolean {
  const required = (process.env.AUTH_REQUIRED || "true").trim().toLowerCase();
  return !(required === "0" || required === "false" || required === "no");
}

function sessionSecret(): string {
  return (
    process.env.SSO_SESSION_SECRET?.trim() ||
    process.env.SSO_CLIENT_SECRET?.trim() ||
    "dev-only-change-me"
  );
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // APIs / static assets keep their own rules (widget public APIs, AuthZ helpers).
  if (
    pathname.startsWith("/api/") ||
    pathname.startsWith("/_next/") ||
    pathname.startsWith("/favicon") ||
    /\.[a-zA-Z0-9]+$/.test(pathname)
  ) {
    return NextResponse.next();
  }

  if (!authRequired()) return NextResponse.next();

  const loggedIn = await hasValidAuthCookie(req.headers.get("cookie"), sessionSecret());

  if (PUBLIC_PATHS.has(pathname)) {
    // Keep public pages browsable even while signed in / pending approval.
    // Only MockSSO jumps into the app for authenticated sessions.
    if (loggedIn && pathname === "/MockSSO") {
      const dest = req.nextUrl.clone();
      dest.pathname = "/overview";
      dest.search = "";
      return NextResponse.redirect(dest);
    }
    return NextResponse.next();
  }

  if (ONBOARD_PATHS.has(pathname)) {
    if (!loggedIn) {
      const login = req.nextUrl.clone();
      login.pathname = "/login";
      login.search = "";
      return NextResponse.redirect(login);
    }
    return NextResponse.next();
  }

  if (loggedIn) return NextResponse.next();

  const login = req.nextUrl.clone();
  login.pathname = "/login";
  login.search = "";
  login.searchParams.set("next", pathname);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image).*)"],
};
