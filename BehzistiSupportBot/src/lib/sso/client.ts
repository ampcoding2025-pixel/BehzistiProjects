import { createRemoteJWKSet, jwtVerify } from "jose";
import { getSsoConfig } from "./config";
import type { SsoTokenResponse, SsoUserInfo } from "./types";

export function buildAuthorizeUrl(
  state: string,
  opts?: { prompt?: "login" | "none" | "consent" },
): string {
  const cfg = getSsoConfig();
  const url = new URL(`${cfg.ssoBaseUrl}/connect/authorize`);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", cfg.scope);
  url.searchParams.set("client_id", cfg.clientId);
  url.searchParams.set("state", state);
  url.searchParams.set("redirect_uri", cfg.redirectUri);
  // Force the IdP login form (avoid silent SSO after local logout).
  if (opts?.prompt) url.searchParams.set("prompt", opts.prompt);
  return url.toString();
}

function basicAuthHeader(clientId: string, clientSecret: string): string {
  const raw = Buffer.from(`${clientId}:${clientSecret}`, "utf8").toString("base64");
  return `Basic ${raw}`;
}

function withTimeout(ms: number): AbortSignal {
  return AbortSignal.timeout(ms);
}

export async function exchangeAuthorizationCode(code: string): Promise<SsoTokenResponse> {
  const cfg = getSsoConfig();
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: cfg.redirectUri,
    scope: cfg.scope,
  });

  const res = await fetch(`${cfg.ssoBaseUrl}/connect/token`, {
    method: "POST",
    headers: {
      Authorization: basicAuthHeader(cfg.clientId, cfg.clientSecret),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
    cache: "no-store",
    signal: withTimeout(12_000),
  });

  const text = await res.text();
  let json: SsoTokenResponse & { error?: string; error_description?: string };
  try {
    json = JSON.parse(text) as typeof json;
  } catch {
    throw new Error(`SSO token endpoint returned non-JSON (${res.status}): ${text.slice(0, 200)}`);
  }

  if (!res.ok || !json.access_token) {
    throw new Error(
      `SSO token exchange failed (${res.status}): ${json.error || text.slice(0, 200)}${
        json.error_description ? ` — ${json.error_description}` : ""
      }`,
    );
  }

  return json;
}

export async function verifyAccessToken(accessToken: string): Promise<void> {
  const cfg = getSsoConfig();
  const jwks = createRemoteJWKSet(
    new URL(`${cfg.ssoBaseUrl}/.well-known/openid-configuration/jwks`),
    { timeoutDuration: 8_000 },
  );
  await jwtVerify(accessToken, jwks, {
    // Org SSO may use opaque or custom iss/aud; signature check is the primary gate.
  });
}

export async function fetchUserInfo(accessToken: string): Promise<SsoUserInfo> {
  const cfg = getSsoConfig();
  const res = await fetch(`${cfg.ssoBaseUrl}/account/userinfo`, {
    method: "GET",
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
    signal: withTimeout(10_000),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`SSO userinfo failed (${res.status}): ${text.slice(0, 200)}`);
  }
  return JSON.parse(text) as SsoUserInfo;
}

export function ssoLogoutUrl(): string {
  const cfg = getSsoConfig();
  // Do not append returnUrl — org IdP leaves the browser on /account/logout when it is set.
  return `${cfg.ssoBaseUrl}/account/logout`;
}
