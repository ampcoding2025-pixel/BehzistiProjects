import { createHmac, randomBytes, timingSafeEqual } from "crypto";
import { mkdir, readFile } from "fs/promises";
import path from "path";
import { getSsoConfig } from "./config";
import type { AuthSessionRecord, AuthUser, SsoUserInfo } from "./types";
import { writeJsonAtomic, runtimeDir } from "@/lib/persist/atomic";

const AUTH_FILE = path.join(runtimeDir(), "auth-sessions.json");

const COOKIE_NAME = "behzisti_auth";
const STATE_COOKIE = "behzisti_sso_state";

type AuthStore = { sessions: Record<string, AuthSessionRecord> };

async function ensureStore(): Promise<AuthStore> {
  await mkdir(runtimeDir(), { recursive: true });
  try {
    const raw = await readFile(AUTH_FILE, "utf8");
    return JSON.parse(raw) as AuthStore;
  } catch {
    const empty: AuthStore = { sessions: {} };
    await writeJsonAtomic(AUTH_FILE, empty);
    return empty;
  }
}

async function saveStore(store: AuthStore) {
  await writeJsonAtomic(AUTH_FILE, store);
}

function sign(value: string): string {
  const secret = getSsoConfig().sessionSecret;
  return createHmac("sha256", secret).update(value).digest("base64url");
}

export function createSignedCookieValue(sessionId: string): string {
  return `${sessionId}.${sign(sessionId)}`;
}

export function parseSignedCookieValue(raw: string | undefined): string | null {
  if (!raw) return null;
  const [sessionId, sig] = raw.split(".");
  if (!sessionId || !sig) return null;
  const expected = sign(sessionId);
  try {
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  } catch {
    return null;
  }
  return sessionId;
}

export function mapUserInfo(info: SsoUserInfo): AuthUser {
  const firstName = info.firstName?.trim() || "";
  const lastName = info.lastName?.trim() || "";
  const displayName =
    [firstName, lastName].filter(Boolean).join(" ") ||
    info.userName ||
    info.nationalCode ||
    info.id ||
    "کاربر SSO";

  return {
    id: String(info.id || info.nationalCode || info.userName || randomBytes(8).toString("hex")),
    userName: info.userName,
    nationalCode: info.nationalCode,
    firstName: info.firstName,
    lastName: info.lastName,
    displayName,
    mobile: info.mobile,
    email: info.email,
    personalCode: info.personalCode,
    organizationAreaCharts: info.OrganizationAreaCharts,
    loginMethod: "sso",
    loggedInAt: new Date().toISOString(),
  };
}

export async function createAuthSession(
  user: AuthUser,
  opts?: { accessTokenExpiresAt?: string },
): Promise<AuthSessionRecord> {
  const store = await ensureStore();
  const now = new Date().toISOString();
  const sessionId = randomBytes(24).toString("base64url");
  const record: AuthSessionRecord = {
    sessionId,
    user,
    accessTokenExpiresAt: opts?.accessTokenExpiresAt,
    createdAt: now,
    updatedAt: now,
  };
  store.sessions[sessionId] = record;
  await saveStore(store);
  return record;
}

export async function getAuthSession(sessionId: string): Promise<AuthSessionRecord | null> {
  const store = await ensureStore();
  return store.sessions[sessionId] ?? null;
}

export async function destroyAuthSession(sessionId: string): Promise<void> {
  const store = await ensureStore();
  delete store.sessions[sessionId];
  await saveStore(store);
}

/** Active SSO sessions for admin authorization UI (newest first). */
export async function listAuthSessions(): Promise<AuthSessionRecord[]> {
  const store = await ensureStore();
  return Object.values(store.sessions).sort((a, b) =>
    (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt),
  );
}

export function authCookieName(): string {
  return COOKIE_NAME;
}

export function stateCookieName(): string {
  return STATE_COOKIE;
}

/** Secure cookies when serving over HTTPS (public domain) or COOKIE_SECURE=true. */
function cookieSecureFlag(): string {
  const forced = (process.env.COOKIE_SECURE || "").trim().toLowerCase();
  if (forced === "1" || forced === "true" || forced === "yes") return "; Secure";
  if (forced === "0" || forced === "false" || forced === "no") return "";
  const origin = (
    process.env.APP_PUBLIC_ORIGIN ||
    process.env.SSO_PUBLIC_ORIGIN ||
    ""
  ).trim().toLowerCase();
  if (origin.startsWith("https://")) return "; Secure";
  if (process.env.NODE_ENV === "production") return "; Secure";
  return "";
}

export function buildAuthCookie(sessionId: string, maxAgeSec = 60 * 60 * 12): string {
  const value = createSignedCookieValue(sessionId);
  return `${COOKIE_NAME}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${cookieSecureFlag()}`;
}

export function clearAuthCookie(): string {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${cookieSecureFlag()}`;
}

export function buildStateCookie(state: string, maxAgeSec = 600): string {
  return `${STATE_COOKIE}=${state}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${cookieSecureFlag()}`;
}

export function clearStateCookie(): string {
  return `${STATE_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${cookieSecureFlag()}`;
}

export function newOAuthState(): string {
  return randomBytes(24).toString("base64url");
}

type OAuthStateStore = { states: Record<string, number> };
const OAUTH_STATE_FILE = path.join(runtimeDir(), "oauth-states.json");
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

async function loadOAuthStates(): Promise<OAuthStateStore> {
  await mkdir(runtimeDir(), { recursive: true });
  try {
    const raw = await readFile(OAUTH_STATE_FILE, "utf8");
    const parsed = JSON.parse(raw) as OAuthStateStore;
    return { states: parsed.states && typeof parsed.states === "object" ? parsed.states : {} };
  } catch {
    return { states: {} };
  }
}

async function saveOAuthStates(store: OAuthStateStore): Promise<void> {
  await writeJsonAtomic(OAUTH_STATE_FILE, store);
}

/** Persist OAuth `state` server-side so VerifySSO still works if the state cookie is dropped. */
export async function rememberOAuthState(state: string): Promise<void> {
  const store = await loadOAuthStates();
  const now = Date.now();
  for (const [key, exp] of Object.entries(store.states)) {
    if (exp < now) delete store.states[key];
  }
  store.states[state] = now + OAUTH_STATE_TTL_MS;
  await saveOAuthStates(store);
}

export async function consumeOAuthState(state: string): Promise<boolean> {
  const store = await loadOAuthStates();
  const now = Date.now();
  const exp = store.states[state];
  delete store.states[state];
  for (const [key, e] of Object.entries(store.states)) {
    if (e < now) delete store.states[key];
  }
  await saveOAuthStates(store);
  return typeof exp === "number" && exp >= now;
}
