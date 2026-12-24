/**
 * Organizational SSO (OIDC authorization-code) settings.
 * See RFP/SSOConnectionHelp.pdf and docs/SSO.md.
 *
 * These two public URLs are NOT interchangeable:
 * - LoginSSO  → starts login (redirects browser to /connect/authorize)
 * - VerifySSO → callback (receives ?code=&state=)
 *
 * Mock mode (SSO_MOCK=true or auto when ClientId/Secret missing):
 * uses local /MockSSO until real credentials arrive — then set
 * SSO_MOCK=false and fill SSO_CLIENT_ID / SSO_CLIENT_SECRET.
 */

export type SsoConfig = {
  enabled: boolean;
  mock: boolean;
  mode: "mock" | "real" | "unconfigured";
  ssoBaseUrl: string;
  clientId: string;
  clientSecret: string;
  /** Absolute callback URL registered with the SSO team (VerifySSO). */
  redirectUri: string;
  /** Where to send the user after a successful VerifySSO. */
  postLoginPath: string;
  /** Public app origin used to build absolute LoginSSO / VerifySSO when needed. */
  publicOrigin: string;
  sessionSecret: string;
  scope: string;
};

function trimSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

function envFlag(name: string, fallback = false): boolean {
  const raw = (process.env[name] || "").trim().toLowerCase();
  if (!raw) return fallback;
  return raw === "1" || raw === "true" || raw === "yes";
}

export function getSsoConfig(): SsoConfig {
  const ssoBaseUrl = trimSlash(process.env.SSO_BASE_URL?.trim() || "");
  const clientId = process.env.SSO_CLIENT_ID?.trim() || "";
  const clientSecret = process.env.SSO_CLIENT_SECRET?.trim() || "";
  const publicOrigin = trimSlash(
    process.env.APP_PUBLIC_ORIGIN?.trim() ||
      process.env.SSO_PUBLIC_ORIGIN?.trim() ||
      "",
  );
  const redirectUri =
    process.env.SSO_REDIRECT_URI?.trim() ||
    (publicOrigin ? `${publicOrigin}/VerifySSO` : "");
  const postLoginPath = process.env.SSO_POST_LOGIN_PATH?.trim() || "/knowledge";
  const sessionSecret =
    process.env.SSO_SESSION_SECRET?.trim() ||
    clientSecret ||
    "dev-only-change-me";

  const hasRealCreds = Boolean(ssoBaseUrl && clientId && clientSecret && redirectUri);
  const mockForced = envFlag("SSO_MOCK", false);
  const mockAuto = envFlag("SSO_MOCK_AUTO", true);
  const mock = mockForced || (mockAuto && !hasRealCreds);
  const enabled = hasRealCreds || mock;
  const mode: SsoConfig["mode"] = mock ? "mock" : hasRealCreds ? "real" : "unconfigured";

  return {
    enabled,
    mock,
    mode,
    ssoBaseUrl,
    clientId,
    clientSecret,
    redirectUri,
    postLoginPath,
    publicOrigin,
    sessionSecret,
    scope: process.env.SSO_SCOPE?.trim() || "openid profile",
  };
}

export function ssoConfigIssues(config: SsoConfig = getSsoConfig()): string[] {
  if (config.mock) return [];
  const issues: string[] = [];
  if (!config.ssoBaseUrl) issues.push("SSO_BASE_URL is missing");
  if (!config.clientId) issues.push("SSO_CLIENT_ID is missing");
  if (!config.clientSecret) issues.push("SSO_CLIENT_SECRET is missing");
  if (!config.redirectUri) {
    issues.push("SSO_REDIRECT_URI or APP_PUBLIC_ORIGIN is missing (needed for VerifySSO callback URL)");
  }
  if (!config.publicOrigin && !process.env.SSO_REDIRECT_URI) {
    issues.push("APP_PUBLIC_ORIGIN is recommended so LoginSSO/VerifySSO absolute URLs are stable");
  }
  return issues;
}

/** Links to introduce to the SSO registration team (after APP_PUBLIC_ORIGIN is known). */
export function proposedSsoRegistrationLinks(origin?: string): {
  redirectUri: string;
  loginSso: string;
} {
  const base = trimSlash(origin || getSsoConfig().publicOrigin || "https://YOUR-DOMAIN.example");
  return {
    redirectUri: `${base}/VerifySSO`,
    loginSso: `${base}/LoginSSO`,
  };
}
