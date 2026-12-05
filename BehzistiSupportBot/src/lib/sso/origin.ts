import { getSsoConfig } from "./config";

/**
 * Browser-reachable origin for redirects.
 * Never use 0.0.0.0 (Next bind address) — browsers reject it.
 */
export function resolveBrowserOrigin(req: Request): string {
  const cfg = getSsoConfig();
  const configured = (cfg.publicOrigin || "").replace(/\/+$/, "");
  if (configured && !isUnreachableHost(configured)) return configured;

  const xfProto = req.headers.get("x-forwarded-proto");
  const xfHost = req.headers.get("x-forwarded-host");
  const host = (xfHost || req.headers.get("host") || "").split(",")[0]?.trim();
  const proto = (xfProto || "http").split(",")[0]?.trim() || "http";

  if (host && !host.startsWith("0.0.0.0")) {
    return `${proto}://${host}`.replace(/\/+$/, "");
  }

  try {
    const fromUrl = new URL(req.url).origin;
    if (!isUnreachableHost(fromUrl)) return fromUrl;
  } catch {
    /* ignore */
  }

  return "http://localhost:3030";
}

function isUnreachableHost(originOrUrl: string): boolean {
  try {
    const u = originOrUrl.includes("://") ? new URL(originOrUrl) : new URL(`http://${originOrUrl}`);
    return u.hostname === "0.0.0.0" || u.hostname === "::" || u.hostname === "[::]";
  } catch {
    return true;
  }
}
