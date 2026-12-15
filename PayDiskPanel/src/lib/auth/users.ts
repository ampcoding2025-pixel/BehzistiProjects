import type { UserRole } from "@/lib/types";
import {
  DEFAULT_USERS,
  normalizeLoginId,
  type AllowlistUser,
} from "@/lib/auth/default-users";
import {
  getCachedPanelUsers,
  type PanelUserRow,
} from "@/lib/auth/panel-store";

export type { AllowlistUser };
export { DEFAULT_USERS, normalizeLoginId };

/** Prefer in-memory cache hydrated from app DB; else env JSON; else DEFAULT_USERS. */
export function loadUsers(): AllowlistUser[] {
  return getCachedPanelUsers().map((u) => ({
    username: u.username,
    password: u.password,
    displayName: u.displayName,
    role: u.role,
    localBypass: u.localBypass,
    hqUserId: u.hqUserId,
    department: u.department,
  }));
}

export function findAllowlistEntry(username: string): AllowlistUser | undefined {
  const uid = normalizeLoginId(username).toLowerCase();
  const row = getCachedPanelUsers().find(
    (u) => u.username.toLowerCase() === uid && u.isEnabled,
  );
  if (!row) return undefined;
  return {
    username: row.username,
    password: row.password,
    displayName: row.displayName,
    role: row.role,
    localBypass: row.localBypass,
    hqUserId: row.hqUserId,
    department: row.department,
  };
}

/** True if username is on the panel allowlist (or local bypass). */
export function isLoginAllowed(username: string): boolean {
  return !!findAllowlistEntry(username);
}

/**
 * Local password match (bypass accounts only).
 * Prefer verifyPanelLocalPassword (DB hash) at login; this is sync fallback.
 */
export function findUser(username: string, password: string) {
  const entry = findAllowlistEntry(username) as
    | PanelUserRow
    | AllowlistUser
    | undefined;
  if (!entry) return undefined;
  const pwd = password.trim();
  const row = entry as PanelUserRow;
  if (row.isEnabled === false) return undefined;
  // App-DB rows may have empty plaintext when PasswordEnc decrypt fails —
  // fall back to seeded DEFAULT_USERS password for local-bypass accounts.
  const seeded = DEFAULT_USERS.find(
    (u) => u.username.toLowerCase() === normalizeLoginId(username).toLowerCase(),
  );
  const expected =
    (entry.password && entry.password.length > 0
      ? entry.password
      : seeded?.password) || "";
  if (!expected) return undefined;
  if ((entry.localBypass || seeded?.localBypass) && expected === pwd) {
    return { ...entry, password: expected, localBypass: true };
  }
  if (!entry.localBypass && expected === pwd) {
    return { ...entry, password: expected };
  }
  return undefined;
}

export function canCreateRequest(role: UserRole) {
  return role === "operator" || role === "admin";
}

export function canRunWorker(role: UserRole) {
  return role === "operator" || role === "admin";
}

export function canManageAdmins(role: UserRole) {
  return role === "admin";
}
