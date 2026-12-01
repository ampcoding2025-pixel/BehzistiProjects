/** Parse request headers into IP / UA / OS / device for login audit. */

export type ClientInfo = {
  ipAddress: string | null;
  userAgent: string | null;
  deviceFamily: string | null;
  osFamily: string | null;
  browserFamily: string | null;
};

export function clientInfoFromRequest(req: Request): ClientInfo {
  const ua = req.headers.get("user-agent") || "";
  const forwarded = req.headers.get("x-forwarded-for") || "";
  const realIp = req.headers.get("x-real-ip") || "";
  const ip =
    forwarded.split(",")[0]?.trim() ||
    realIp.trim() ||
    req.headers.get("cf-connecting-ip")?.trim() ||
    null;

  return {
    ipAddress: ip,
    userAgent: ua.slice(0, 500) || null,
    deviceFamily: detectDevice(ua),
    osFamily: detectOs(ua),
    browserFamily: detectBrowser(ua),
  };
}

function detectOs(ua: string): string | null {
  const s = ua.toLowerCase();
  if (/windows nt 10/.test(s)) return "Windows 10/11";
  if (/windows nt 6\.3/.test(s)) return "Windows 8.1";
  if (/windows nt 6\.1/.test(s)) return "Windows 7";
  if (/windows/.test(s)) return "Windows";
  if (/android/.test(s)) return "Android";
  if (/iphone|ipad|ipod/.test(s)) return "iOS";
  if (/mac os x|macintosh/.test(s)) return "macOS";
  if (/cros/.test(s)) return "Chrome OS";
  if (/linux/.test(s)) return "Linux";
  return ua ? "Other" : null;
}

function detectDevice(ua: string): string | null {
  const s = ua.toLowerCase();
  if (/ipad|tablet/.test(s)) return "Tablet";
  if (/mobi|iphone|android/.test(s)) return "Mobile";
  if (/bot|crawler|spider/.test(s)) return "Bot";
  if (ua) return "Desktop";
  return null;
}

function detectBrowser(ua: string): string | null {
  const s = ua.toLowerCase();
  if (/edg\//.test(s)) return "Edge";
  if (/chrome\//.test(s) && !/edg\//.test(s)) return "Chrome";
  if (/firefox\//.test(s)) return "Firefox";
  if (/safari\//.test(s) && !/chrome\//.test(s)) return "Safari";
  if (/opr\//.test(s) || /opera/.test(s)) return "Opera";
  return ua ? "Other" : null;
}
