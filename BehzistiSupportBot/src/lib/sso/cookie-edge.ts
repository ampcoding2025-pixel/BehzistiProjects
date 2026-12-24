/** Edge-safe verification of the signed auth cookie (HMAC-SHA256, base64url). */

const COOKIE_NAME = "behzisti_auth";

function toBase64Url(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let out = 0;
  for (let i = 0; i < a.length; i++) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return out === 0;
}

export function readAuthCookieRaw(cookieHeader: string | null | undefined): string | null {
  if (!cookieHeader) return null;
  const part = cookieHeader
    .split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${COOKIE_NAME}=`));
  if (!part) return null;
  return part.slice(COOKIE_NAME.length + 1);
}

export async function verifyAuthCookieSignature(
  raw: string | null | undefined,
  secret: string,
): Promise<boolean> {
  if (!raw || !secret) return false;
  const [sessionId, sig] = raw.split(".");
  if (!sessionId || !sig) return false;

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(sessionId));
  const expected = toBase64Url(mac);
  return timingSafeEqual(expected, sig);
}

export async function hasValidAuthCookie(
  cookieHeader: string | null | undefined,
  secret: string,
): Promise<boolean> {
  return verifyAuthCookieSignature(readAuthCookieRaw(cookieHeader), secret);
}
