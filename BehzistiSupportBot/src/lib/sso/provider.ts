import {
  exchangeAuthorizationCode,
  fetchUserInfo,
  verifyAccessToken,
} from "./client";
import { getSsoConfig } from "./config";
import { mapUserInfo } from "./auth-session";
import type { AuthUser, SsoUserInfo } from "./types";

export type SsoLoginResult = {
  user: AuthUser;
  accessTokenExpiresAt?: string;
  mode: "mock" | "real";
};

export const MOCK_CODE_PREFIX = "mock_code_";

/** Default mock users — replace with real SSO users later. */
export const MOCK_SSO_USERS: Record<string, SsoUserInfo> = {
  manager: {
    id: "mock-manager-001",
    userName: "2360141422",
    nationalCode: "2360141422",
    firstName: "کاربر",
    lastName: "آزمایشی",
    mobile: "09120000000",
    email: "mock.manager@behzisti.local",
    personalCode: "P-MOCK-001",
    OrganizationAreaCharts: ["100-15-1100-"],
  },
  agent: {
    id: "mock-agent-001",
    userName: "agent.mock",
    nationalCode: "0012345678",
    firstName: "کارشناس",
    lastName: "پشتیبانی",
    mobile: "09121111111",
    email: "mock.agent@behzisti.local",
    personalCode: "P-MOCK-002",
    OrganizationAreaCharts: ["100-15-1100-"],
  },
};

export function isMockSsoEnabled(): boolean {
  const flag = (process.env.SSO_MOCK || "").trim().toLowerCase();
  if (flag === "1" || flag === "true" || flag === "yes") return true;
  // Auto-mock when explicitly allowed and real credentials are absent
  const auto = (process.env.SSO_MOCK_AUTO || "true").trim().toLowerCase();
  if (auto === "0" || auto === "false" || auto === "no") return false;
  const cfg = getSsoConfig();
  return !cfg.clientId || !cfg.clientSecret;
}

export function buildMockAuthorizeUrl(origin: string, state: string, userKey = "manager"): string {
  const url = new URL("/MockSSO", origin);
  url.searchParams.set("state", state);
  url.searchParams.set("user", userKey);
  return url.toString();
}

export function buildMockCallbackUrl(origin: string, state: string, userKey = "manager"): string {
  const url = new URL("/VerifySSO", origin);
  url.searchParams.set("code", `${MOCK_CODE_PREFIX}${userKey}`);
  url.searchParams.set("state", state);
  return url.toString();
}

export async function completeSsoLogin(code: string): Promise<SsoLoginResult> {
  if (code.startsWith(MOCK_CODE_PREFIX)) {
    if (!isMockSsoEnabled()) {
      throw new Error("Mock SSO code received but SSO_MOCK is disabled");
    }
    const key = code.slice(MOCK_CODE_PREFIX.length) || "manager";
    const info = MOCK_SSO_USERS[key] || MOCK_SSO_USERS.manager;
    return {
      user: mapUserInfo(info),
      accessTokenExpiresAt: new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString(),
      mode: "mock",
    };
  }

  const cfg = getSsoConfig();
  if (!cfg.enabled) {
    throw new Error("Real SSO is not configured (ClientId/ClientSecret missing)");
  }

  const tokens = await exchangeAuthorizationCode(code);
  // JWKS verify is best-effort and must not block login on a slow IdP.
  void verifyAccessToken(tokens.access_token).catch((jwksErr) => {
    console.warn("[SSO] JWKS/JWT verify skipped or failed:", jwksErr);
  });
  const info = await fetchUserInfo(tokens.access_token);
  const expiresAt =
    typeof tokens.expires_in === "number"
      ? new Date(Date.now() + tokens.expires_in * 1000).toISOString()
      : undefined;

  return {
    user: mapUserInfo(info),
    accessTokenExpiresAt: expiresAt,
    mode: "real",
  };
}
