import { mkdir, readFile } from "fs/promises";
import path from "path";
import { writeJsonAtomic, runtimeDir } from "@/lib/persist/atomic";
import type { AuthUser } from "./types";
import type { AgentRole } from "@/lib/types";
import {
  getCategoryAclStore,
  saveCategoryAclStore,
} from "@/lib/category-acl";
import { clampToPlatformAdmin } from "@/lib/platform-admin";

export type SsoApprovalStatus = "pending_onboarding" | "pending_approval" | "approved" | "rejected";

/**
 * Local directory of SSO principals seen by the app.
 * Passwords are never stored — only identity fields from SSO.
 */
export type SsoDirectoryUser = {
  /** Stable ACL / lookup key (prefer userName → personalCode → email → id). */
  key: string;
  id: string;
  userName?: string;
  personalCode?: string;
  nationalCode?: string;
  email?: string;
  displayName: string;
  mobile?: string;
  firstSeenAt: string;
  lastLoginAt: string;
  loginCount: number;
  /** Optional department chosen at onboarding / set by admin */
  departmentId?: string;
  requestedDepartmentId?: string;
  /** Role requested by the user during onboarding (admin confirms at approval) */
  requestedRole?: AgentRole;
  approvalStatus: SsoApprovalStatus;
  onboardingComplete: boolean;
  /** Role assigned when admin approves (also mirrored to LiveAgent) */
  assignedRole?: AgentRole;
  approvedAt?: string;
  approvedBy?: string;
  rejectedReason?: string;
};

type DirectoryStore = {
  users: Record<string, SsoDirectoryUser>;
};

const FILE = path.join(runtimeDir(), "sso-users.json");

function norm(value?: string | null): string {
  return (value || "").trim().toLowerCase();
}

/** Canonical key used in category ACL `users` map. */
export function ssoAclKey(user: AuthUser | SsoDirectoryUser): string {
  const raw =
    ("userName" in user && user.userName) ||
    ("personalCode" in user && user.personalCode) ||
    ("nationalCode" in user && user.nationalCode) ||
    ("email" in user && user.email) ||
    user.id;
  return String(raw || user.id).trim();
}

async function loadStore(): Promise<DirectoryStore> {
  await mkdir(runtimeDir(), { recursive: true });
  try {
    const raw = await readFile(FILE, "utf8");
    const parsed = JSON.parse(raw) as Partial<DirectoryStore>;
    const users: Record<string, SsoDirectoryUser> = {};
    for (const [k, u] of Object.entries(parsed.users || {})) {
      users[k] = normalizeUser(u as SsoDirectoryUser);
    }
    return { users };
  } catch {
    const empty: DirectoryStore = { users: {} };
    await writeJsonAtomic(FILE, empty);
    return empty;
  }
}

function normalizeUser(u: SsoDirectoryUser): SsoDirectoryUser {
  const status =
    u.approvalStatus ||
    (u.onboardingComplete ? "pending_approval" : "pending_onboarding");
  const assignedRole = u.assignedRole
    ? clampToPlatformAdmin(u.assignedRole, [
        u.key,
        u.userName,
        u.nationalCode,
        u.personalCode,
        u.id,
      ])
    : u.assignedRole;
  return {
    ...u,
    approvalStatus: status,
    onboardingComplete: Boolean(u.onboardingComplete) || status !== "pending_onboarding",
    assignedRole,
  };
}

async function saveStore(store: DirectoryStore): Promise<void> {
  await writeJsonAtomic(FILE, store);
}

export async function listSsoDirectoryUsers(): Promise<SsoDirectoryUser[]> {
  const store = await loadStore();
  let dirty = false;
  for (const [key, raw] of Object.entries(store.users)) {
    const next = normalizeUser(raw);
    if (next.assignedRole !== raw.assignedRole) {
      store.users[key] = next;
      dirty = true;
    }
  }
  if (dirty) await saveStore(store);
  return Object.values(store.users)
    .map(normalizeUser)
    .sort((a, b) => b.lastLoginAt.localeCompare(a.lastLoginAt));
}

export async function getSsoDirectoryUser(
  keyOrId: string,
): Promise<SsoDirectoryUser | null> {
  const store = await loadStore();
  const n = norm(keyOrId);
  return (
    store.users[keyOrId] ||
    Object.values(store.users).find(
      (u) =>
        norm(u.key) === n ||
        norm(u.id) === n ||
        norm(u.userName) === n ||
        norm(u.email) === n ||
        norm(u.personalCode) === n,
    ) ||
    null
  );
}

/**
 * Upsert SSO user into local directory and ensure an ACL user row exists
 * (empty categories until an admin grants access).
 */
export async function upsertSsoDirectoryUser(
  user: AuthUser,
): Promise<SsoDirectoryUser> {
  const store = await loadStore();
  const key = ssoAclKey(user);
  const now = new Date().toISOString();
  const prev = store.users[key] ||
    Object.values(store.users).find(
      (u) =>
        norm(u.id) === norm(user.id) ||
        (user.userName && norm(u.userName) === norm(user.userName)) ||
        (user.email && norm(u.email) === norm(user.email)),
    );

  const next: SsoDirectoryUser = {
    key,
    id: user.id,
    userName: user.userName || prev?.userName,
    personalCode: user.personalCode || prev?.personalCode,
    nationalCode: user.nationalCode || prev?.nationalCode,
    email: user.email || prev?.email,
    displayName: user.displayName || prev?.displayName || key,
    mobile: user.mobile || prev?.mobile,
    firstSeenAt: prev?.firstSeenAt || now,
    lastLoginAt: now,
    loginCount: (prev?.loginCount || 0) + 1,
    departmentId: prev?.departmentId,
    requestedDepartmentId: prev?.requestedDepartmentId,
    requestedRole: prev?.requestedRole,
    approvalStatus: prev?.approvalStatus || "pending_onboarding",
    onboardingComplete: prev?.onboardingComplete || false,
    assignedRole: prev?.assignedRole,
    approvedAt: prev?.approvedAt,
    approvedBy: prev?.approvedBy,
    rejectedReason: prev?.rejectedReason,
  };

  if (prev && prev.key !== key) {
    delete store.users[prev.key];
  }
  store.users[key] = next;
  await saveStore(store);

  const acl = await getCategoryAclStore();
  const hasKey =
    Object.prototype.hasOwnProperty.call(acl.users, key) ||
    Object.keys(acl.users).some((k) => norm(k) === norm(key));
  if (!hasKey) {
    acl.users[key] = [];
    await saveCategoryAclStore(acl);
  }

  return next;
}

export async function completeSsoOnboarding(
  key: string,
  opts: { departmentId?: string | null; requestedRole?: AgentRole | null },
): Promise<SsoDirectoryUser> {
  const store = await loadStore();
  const user = store.users[key] || (await getSsoDirectoryUser(key));
  if (!user) throw new Error("USER_NOT_FOUND");
  const dept = opts.departmentId?.trim() || undefined;
  const role = opts.requestedRole || undefined;
  const next: SsoDirectoryUser = {
    ...user,
    requestedDepartmentId: dept,
    departmentId: dept || user.departmentId,
    requestedRole: role || user.requestedRole,
    onboardingComplete: true,
    approvalStatus:
      user.approvalStatus === "approved" ? "approved" : "pending_approval",
  };
  store.users[next.key] = next;
  await saveStore(store);
  return next;
}

export async function approveSsoUser(
  key: string,
  opts: {
    role: AgentRole;
    departmentId?: string;
    by?: string;
  },
): Promise<SsoDirectoryUser> {
  const store = await loadStore();
  const user =
    store.users[key] ||
    Object.values(store.users).find((u) => norm(u.key) === norm(key));
  if (!user) throw new Error("USER_NOT_FOUND");
  const now = new Date().toISOString();
  const safeRole = clampToPlatformAdmin(opts.role, [
    user.key,
    user.userName,
    user.nationalCode,
    user.personalCode,
    user.id,
  ]);
  const next: SsoDirectoryUser = {
    ...user,
    approvalStatus: "approved",
    onboardingComplete: true,
    assignedRole: safeRole,
    departmentId: opts.departmentId || user.departmentId || user.requestedDepartmentId,
    approvedAt: now,
    approvedBy: opts.by,
    rejectedReason: undefined,
  };
  store.users[next.key] = next;
  await saveStore(store);
  return next;
}

export async function rejectSsoUser(
  key: string,
  opts: { reason?: string; by?: string },
): Promise<SsoDirectoryUser> {
  const store = await loadStore();
  const user =
    store.users[key] ||
    Object.values(store.users).find((u) => norm(u.key) === norm(key));
  if (!user) throw new Error("USER_NOT_FOUND");
  const next: SsoDirectoryUser = {
    ...user,
    approvalStatus: "rejected",
    rejectedReason: opts.reason,
    approvedBy: opts.by,
  };
  store.users[next.key] = next;
  await saveStore(store);
  return next;
}
