import { randomBytes, scryptSync, timingSafeEqual } from "crypto";
import { mkdir, readFile } from "fs/promises";
import path from "path";
import { writeJsonAtomic, runtimeDir } from "@/lib/persist/atomic";
import type { AuthUser } from "@/lib/sso/types";

export type LocalUserRecord = {
  id: string;
  username: string;
  displayName: string;
  email?: string;
  /** scrypt hash: scrypt$N$r$p$saltHex$hashHex */
  passwordHash: string;
  enabled: boolean;
  /** When true, directory is auto-approved as admin on login */
  autoApproveAdmin?: boolean;
  createdAt: string;
  updatedAt: string;
};

type LocalUsersStore = {
  version: 1;
  users: LocalUserRecord[];
};

const FILE = path.join(runtimeDir(), "local-users.json");

function normalizeUsername(value: string): string {
  return value.trim().toLowerCase();
}

function hashPassword(password: string, salt = randomBytes(16)): string {
  const N = 16384;
  const r = 8;
  const p = 1;
  const hash = scryptSync(password, salt, 64, { N, r, p });
  return `scrypt$${N}$${r}$${p}$${salt.toString("hex")}$${hash.toString("hex")}`;
}

function verifyPassword(password: string, encoded: string): boolean {
  const parts = encoded.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const salt = Buffer.from(parts[4], "hex");
  const expected = Buffer.from(parts[5], "hex");
  if (!salt.length || !expected.length || !N || !r || !p) return false;
  try {
    const actual = scryptSync(password, salt, expected.length, { N, r, p });
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

async function loadStore(): Promise<LocalUsersStore> {
  await mkdir(runtimeDir(), { recursive: true });
  try {
    const raw = await readFile(FILE, "utf8");
    const parsed = JSON.parse(raw) as LocalUsersStore;
    if (!parsed || !Array.isArray(parsed.users)) {
      return { version: 1, users: [] };
    }
    return { version: 1, users: parsed.users };
  } catch {
    return { version: 1, users: [] };
  }
}

async function saveStore(store: LocalUsersStore): Promise<void> {
  await writeJsonAtomic(FILE, store);
}

/** Ensure at least one local admin exists (env or safe bootstrap defaults). */
export async function ensureLocalUsersSeeded(): Promise<void> {
  const store = await loadStore();
  if (store.users.length > 0) return;

  const username = (
    process.env.LOCAL_ADMIN_USERNAME ||
    "admin"
  ).trim();
  const password = (
    process.env.LOCAL_ADMIN_PASSWORD ||
    "Behzisti@Local1"
  ).trim();
  const displayName = (
    process.env.LOCAL_ADMIN_DISPLAY_NAME ||
    "مدیر محلی"
  ).trim();
  const now = new Date().toISOString();
  store.users.push({
    id: `local-${randomBytes(8).toString("hex")}`,
    username: normalizeUsername(username),
    displayName,
    email: `${normalizeUsername(username)}@local.behzisti`,
    passwordHash: hashPassword(password),
    enabled: true,
    autoApproveAdmin: true,
    createdAt: now,
    updatedAt: now,
  });
  await saveStore(store);
  console.info(
    `[local-auth] Seeded local admin user "${normalizeUsername(username)}". Change LOCAL_ADMIN_PASSWORD in production.`,
  );
}

export async function findLocalUserByUsername(
  username: string,
): Promise<LocalUserRecord | null> {
  await ensureLocalUsersSeeded();
  const store = await loadStore();
  const key = normalizeUsername(username);
  return store.users.find((u) => u.username === key) ?? null;
}

export async function authenticateLocalUser(
  username: string,
  password: string,
): Promise<AuthUser | null> {
  const user = await findLocalUserByUsername(username);
  if (!user || !user.enabled) return null;
  if (!password || !verifyPassword(password, user.passwordHash)) return null;

  return {
    id: user.id,
    userName: user.username,
    displayName: user.displayName,
    email: user.email,
    loginMethod: "local",
    loggedInAt: new Date().toISOString(),
  };
}

export async function listLocalUsersPublic(): Promise<
  Array<Pick<LocalUserRecord, "id" | "username" | "displayName" | "enabled">>
> {
  await ensureLocalUsersSeeded();
  const store = await loadStore();
  return store.users.map((u) => ({
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    enabled: u.enabled,
  }));
}

export async function createLocalUser(input: {
  username: string;
  password: string;
  displayName?: string;
  email?: string;
  autoApproveAdmin?: boolean;
}): Promise<LocalUserRecord> {
  await ensureLocalUsersSeeded();
  const store = await loadStore();
  const username = normalizeUsername(input.username);
  if (!username || input.password.length < 6) {
    throw new Error("username_or_password_invalid");
  }
  if (store.users.some((u) => u.username === username)) {
    throw new Error("username_exists");
  }
  const now = new Date().toISOString();
  const record: LocalUserRecord = {
    id: `local-${randomBytes(8).toString("hex")}`,
    username,
    displayName: (input.displayName || username).trim(),
    email: input.email?.trim() || undefined,
    passwordHash: hashPassword(input.password),
    enabled: true,
    autoApproveAdmin: Boolean(input.autoApproveAdmin),
    createdAt: now,
    updatedAt: now,
  };
  store.users.push(record);
  await saveStore(store);
  return record;
}

export { hashPassword, verifyPassword, normalizeUsername };
