import { NextResponse } from "next/server";

/**
 * CORS allowlist — replaces Access-Control-Allow-Origin: *.
 * Configure with CORS_ALLOWED_ORIGINS=comma-separated origins.
 * Empty list → same-origin only (no ACAO header for cross-origin).
 */
export function allowedCorsOrigins(): string[] {
  const fromEnv = (process.env.CORS_ALLOWED_ORIGINS || "")
    .split(",")
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter(Boolean);

  const publicOrigin = (process.env.APP_PUBLIC_ORIGIN || "").trim().replace(/\/+$/, "");
  const defaults = [
    "http://localhost:3030",
    "http://127.0.0.1:3030",
    "https://chat.behzisti.ir",
    "http://10.0.28.31:3030",
  ];

  const set = new Set<string>([...defaults, ...fromEnv]);
  if (publicOrigin) set.add(publicOrigin);
  return [...set];
}

export function resolveCorsOrigin(requestOrigin: string | null): string | null {
  if (!requestOrigin) return null;
  const normalized = requestOrigin.replace(/\/+$/, "");
  return allowedCorsOrigins().includes(normalized) ? normalized : null;
}

export function withCors(req: Request, res: NextResponse): NextResponse {
  const origin = resolveCorsOrigin(req.headers.get("origin"));
  if (origin) {
    res.headers.set("Access-Control-Allow-Origin", origin);
    res.headers.set("Vary", "Origin");
    res.headers.set("Access-Control-Allow-Credentials", "true");
  }
  res.headers.set("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.headers.set(
    "Access-Control-Allow-Headers",
    "Content-Type, X-App-Id, Authorization",
  );
  return res;
}

export function corsPreflight(req: Request): NextResponse {
  return withCors(req, new NextResponse(null, { status: 204 }));
}
