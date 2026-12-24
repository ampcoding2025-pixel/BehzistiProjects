import type { DiskFamily, UserRole } from "@/lib/types";
import { loadUsers } from "@/lib/auth/users";
import {
  MOSTAMARI_ACCESS_TYPES,
  type AccessTypeRef,
} from "@/lib/auth/disk-types";
import {
  YARANE_DOC_TYPES,
  YARANE_EXTRA_TYPES,
} from "@/lib/wizard/yarane-types";
import {
  getAccessEnforced,
  listAllAccessUsers,
  listUserGrants,
  loadPanelUsersFromDb,
  replaceUserGrants,
  setAccessEnforced,
  setPanelUserRole,
  findPanelUser,
} from "@/lib/auth/panel-store";
import {
  bestPersonName,
  resolveDbUserContacts,
  resolveDbUserDisplayNames,
} from "@/lib/auth/db-users";

export type { AccessTypeRef };

export type UserSupplyAccess = {
  username: string;
  dbUserId?: number | null;
  displayName?: string;
  /** Optional org unit (e.g. مالی) — blank if unknown */
  department?: string;
  /** @deprecated v1 — migrated into typeRefs */
  supplyLocationIds?: number[];
  typeRefs: AccessTypeRef[];
  canCreate: boolean;
  canApprove: boolean;
  /** Download bank / یارانه diskette files */
  canDownloadDiskette: boolean;
  /** Download diskette while txn is still پیش‌نویس (+ BankReturn draft file) */
  canDownloadDraft: boolean;
  /** See all transactions (bypass type ACL for list/view) */
  canObserve: boolean;
  /** Cancel an unapproved yarane draft */
  canCancel: boolean;
};

type AccessFile = {
  version: 2;
  /** When false, users without a row keep full type access (compat). */
  enforced: boolean;
  users: UserSupplyAccess[];
};

function allYaraneRefs(): AccessTypeRef[] {
  return [
    ...YARANE_DOC_TYPES.map((t) => ({
      family: "yarane" as const,
      typeId: String(t.supplyLocationId),
      label: `#${t.supplyLocationId} · ${t.shortFa}`,
      description: `#${t.supplyLocationId} · ${t.titleFa}`,
    })),
    ...YARANE_EXTRA_TYPES.map((t) => ({
      family: "yarane" as const,
      typeId: String(t.supplyLocationId),
      label: `#${t.supplyLocationId} · ${t.shortFa}`,
      description: `#${t.supplyLocationId} · ${t.titleFa}`,
    })),
  ];
}

function defaultFile(): AccessFile {
  const yarane = allYaraneRefs();
  return {
    version: 2,
    enforced: false,
    users: loadUsers()
      .filter((u) => u.role !== "admin")
      .map((u) => ({
        username: u.username,
        displayName: u.displayName,
        typeRefs: [...yarane],
        canCreate: u.role === "operator",
        canApprove: u.role === "operator",
        canDownloadDiskette: u.role === "operator" || u.role === "finance_viewer",
        canDownloadDraft: false,
        canObserve: false,
        canCancel: false,
      })),
  };
}

async function loadAccessFileFromDb(): Promise<AccessFile> {
  const enforced = await getAccessEnforced();
  const users = await listAllAccessUsers();
  return {
    version: 2,
    enforced,
    users: users.map((u) => ({
      username: u.username,
      displayName: u.displayName,
      department: u.department,
      dbUserId: u.dbUserId ?? null,
      typeRefs: u.typeRefs,
      canCreate: !!u.canCreate,
      canApprove: !!u.canApprove,
      canDownloadDiskette: u.canDownloadDiskette !== false,
      canDownloadDraft: !!u.canDownloadDraft,
      canObserve: !!u.canObserve,
      canCancel: !!u.canCancel,
    })),
  };
}

export async function readAccessFile(opts?: {
  /** When true (default for GET), hang → defaults. Writes must pass false. */
  allowFallback?: boolean;
}): Promise<AccessFile> {
  const allowFallback = opts?.allowFallback !== false;
  // App DB (ODBC) can hang under NSSM — never block the access page forever.
  const load = loadAccessFileFromDb();

  try {
    if (!allowFallback) return await load;
    return await Promise.race([
      load,
      new Promise<AccessFile>((resolve) =>
        setTimeout(() => resolve(defaultFile()), 8000),
      ),
    ]);
  } catch {
    if (!allowFallback) throw new Error("خواندن دسترسی از دیتابیس پنل ناموفق بود");
    return defaultFile();
  }
}

export async function writeAccessFile(file: {
  enforced: boolean;
  users: UserSupplyAccess[];
}) {
  await setAccessEnforced(!!file.enforced, "settings");
  for (const u of file.users) {
    await replaceUserGrants(u.username.trim(), dedupeRefs(u.typeRefs || []), {
      canCreate: !!u.canCreate,
      canApprove: !!u.canApprove,
      canDownloadDiskette: u.canDownloadDiskette !== false,
      canDownloadDraft: !!u.canDownloadDraft,
      canObserve: !!u.canObserve,
      canCancel: !!u.canCancel,
      actor: "settings",
      displayName: u.displayName,
      department: u.department ?? "",
      hqUserId: u.username.trim(),
    });
  }
  // Never fall back to defaultFile after write — that re-checks create/approve.
  return readAccessFile({ allowFallback: false });
}

/** Drop one supply/type grant from a user and leave their other grants and flags. */
export async function removeUserGrant(
  username: string,
  family: DiskFamily,
  typeId: string,
) {
  const uid = username.trim();
  if (!uid) throw new Error("نام کاربری نامعتبر");
  const wantFamily = family === "mostamari" ? "mostamari" : "yarane";
  const wantId = String(typeId);
  const panel = await findPanelUser(uid);
  if (!panel) {
    return readAccessFile({ allowFallback: false });
  }
  const current = await listUserGrants(uid);
  const next = current.filter(
    (r) => !(r.family === wantFamily && String(r.typeId) === wantId),
  );
  if (next.length === current.length) {
    return readAccessFile({ allowFallback: false });
  }
  await replaceUserGrants(uid, dedupeRefs(next), { actor: "settings" });
  return readAccessFile({ allowFallback: false });
}

/** Save one user only (App DB) — safe from any HQ target. */
export async function writeOneUserAccess(
  user: UserSupplyAccess,
  enforced = true,
  opts?: { panelAdmin?: boolean },
) {
  await setAccessEnforced(!!enforced, "settings");
  // ACL editor is for operators; keep role in sync so flags are not ignored at login.
  if (opts?.panelAdmin === true) {
    await setPanelUserRole(user.username.trim(), "admin", {
      actor: "settings",
      displayName: user.displayName,
    });
  } else {
    await setPanelUserRole(user.username.trim(), "operator", {
      actor: "settings",
      displayName: user.displayName,
    });
  }
  await replaceUserGrants(
    user.username.trim(),
    dedupeRefs(user.typeRefs || []),
    {
      canCreate: !!user.canCreate,
      canApprove: !!user.canApprove,
      canDownloadDiskette: user.canDownloadDiskette !== false,
      canDownloadDraft: !!user.canDownloadDraft,
      canObserve: !!user.canObserve,
      canCancel: !!user.canCancel,
      actor: "settings",
      displayName: user.displayName,
      department: user.department ?? "",
      hqUserId: user.username.trim(),
    },
  );
  // Never fall back to defaultFile after write — that re-checks create/approve.
  return readAccessFile({ allowFallback: false });
}

function catalogByKey(): Map<string, AccessTypeRef> {
  const map = new Map<string, AccessTypeRef>();
  for (const t of [...allYaraneRefs(), ...MOSTAMARI_ACCESS_TYPES]) {
    map.set(`${t.family}:${t.typeId}`, t);
  }
  return map;
}

/** Fill truncated saved grants with full catalog title for hover tooltips. */
export function enrichTypeRefs(refs: AccessTypeRef[]): AccessTypeRef[] {
  const cat = catalogByKey();
  return refs.map((r) => {
    const family = r.family === "mostamari" ? "mostamari" : "yarane";
    const hit = cat.get(`${family}:${r.typeId}`);
    return {
      family,
      typeId: String(r.typeId),
      label: String(r.label || hit?.label || r.typeId),
      description:
        r.description ||
        hit?.description ||
        hit?.label ||
        String(r.label || r.typeId),
    };
  });
}

function dedupeRefs(refs: AccessTypeRef[]): AccessTypeRef[] {
  const map = new Map<string, AccessTypeRef>();
  for (const r of enrichTypeRefs(refs)) {
    const key = `${r.family}:${r.typeId}`;
    map.set(key, r);
  }
  return [...map.values()];
}

export type EffectiveAccess = {
  username: string;
  role: UserRole;
  /** null = unrestricted (admin / not yet enforced) */
  allowedSupplyIds: number[] | null;
  allowedMostamariIds: string[] | null;
  canCreate: boolean;
  canApprove: boolean;
  canDownloadDiskette: boolean;
  canDownloadDraft: boolean;
  canObserve: boolean;
  canCancel: boolean;
};

export async function getEffectiveAccess(
  username: string,
  role: UserRole,
): Promise<EffectiveAccess> {
  if (role === "admin") {
    return {
      username,
      role,
      allowedSupplyIds: null,
      allowedMostamariIds: null,
      canCreate: true,
      canApprove: true,
      canDownloadDiskette: true,
      canDownloadDraft: true,
      canObserve: true,
      canCancel: true,
    };
  }

  // App-DB (ODBC) can hang — for non-admins fail closed (empty grants), not open.
  const lockedOut: EffectiveAccess = {
    username,
    role,
    allowedSupplyIds: [],
    allowedMostamariIds: [],
    canCreate: false,
    canApprove: false,
    canDownloadDiskette: false,
    canDownloadDraft: false,
    canObserve: false,
    canCancel: false,
  };
  /** Pre-ACL compat only when enforcement is off and user has no grant rows. */
  const unrestrictedCompat: EffectiveAccess = {
    username,
    role,
    allowedSupplyIds: null,
    allowedMostamariIds: null,
    canCreate: role === "operator",
    canApprove: role === "operator",
    canDownloadDiskette: role === "operator" || role === "finance_viewer",
    canDownloadDraft: false,
    canObserve: false,
    canCancel: false,
  };

  try {
    const timed = Promise.race([
      (async () => {
        const enforced = await getAccessEnforced();
        const panel = await findPanelUser(username);
        const typeRefs = await listUserGrants(username).catch(
          () => [] as AccessTypeRef[],
        );

        if (!enforced && typeRefs.length === 0 && !panel) {
          return unrestrictedCompat;
        }

        if (typeRefs.length === 0 && !panel) {
          return lockedOut;
        }

        const yarane = typeRefs
          .filter((t) => t.family === "yarane")
          .map((t) => Number(t.typeId))
          .filter((n) => Number.isFinite(n) && n > 0);
        const mostamari = typeRefs
          .filter((t) => t.family === "mostamari")
          .map((t) => t.typeId);

        // Honor PanelUser flags even when no type grants yet (diskette-only setup).
        const flags = {
          canCreate:
            role === "finance_viewer"
              ? false
              : panel
                ? !!panel.canCreate
                : false,
          canApprove:
            role === "finance_viewer"
              ? false
              : panel
                ? !!panel.canApprove
                : false,
          canDownloadDiskette: panel
            ? panel.canDownloadDiskette !== false
            : false,
          canDownloadDraft: panel ? !!panel.canDownloadDraft : false,
          canObserve: panel ? !!panel.canObserve : false,
          canCancel: panel ? !!panel.canCancel : false,
        };

        // Observable users see all transaction types (null = unrestricted).
        if (flags.canObserve) {
          return {
            username,
            role,
            allowedSupplyIds: null,
            allowedMostamariIds: null,
            ...flags,
          };
        }

        // Panel user with no type grants → no types visible until admin assigns.
        if (panel && typeRefs.length === 0) {
          return {
            username,
            role,
            allowedSupplyIds: [],
            allowedMostamariIds: [],
            ...flags,
          };
        }

        return {
          username,
          role,
          allowedSupplyIds: yarane,
          allowedMostamariIds: mostamari,
          ...flags,
        };
      })(),
      new Promise<EffectiveAccess>((resolve) =>
        setTimeout(() => resolve(lockedOut), 4000),
      ),
    ]);
    return await timed;
  } catch {
    return lockedOut;
  }
}

/** Sidebar: تنظیمات — admin only */
export function canSeeSettings(role: UserRole) {
  return role === "admin";
}

/**
 * Sidebar: تراکنش‌ها — admin always; others only with at least one granted type.
 * Unrestricted null (pre-ACL) does not count as granted for non-admins.
 */
export function canSeeTransactions(access: EffectiveAccess) {
  if (access.role === "admin" || access.canObserve) return true;
  const yarane = access.allowedSupplyIds;
  const mostamari = access.allowedMostamariIds;
  if (yarane === null || mostamari === null) return false;
  return yarane.length > 0 || mostamari.length > 0;
}

export type YaraneCreateOwner = { name: string; contact: string };

/** Users granted create access on these yarane supply ids. Admins are not included. */
export async function listYaraneCreateOwners(supplyIds: number[]): Promise<YaraneCreateOwner[]> {
  const wanted = new Set(
    supplyIds.map((n) => Number(n)).filter((n) => Number.isFinite(n) && n > 0).map(String),
  );
  if (!wanted.size) return [];
  const [users, grants] = await Promise.all([
    loadPanelUsersFromDb(),
    listAllAccessUsers(),
  ]);
  const enabled = new Set(
    users.filter((u) => u.isEnabled && u.role !== "admin" && u.canCreate).map((u) => u.username.toLowerCase()),
  );
  const matched = grants.filter((user) => {
    const key = user.username.toLowerCase();
    if (!enabled.has(key) || !user.canCreate) return false;
    return user.typeRefs.some(
      (ref) => ref.family === "yarane" && wanted.has(String(ref.typeId)),
    );
  });
  let personnel: Record<string, string> = {};
  let contacts: Record<string, string> = {};
  try {
    personnel = await resolveDbUserDisplayNames(matched.map((user) => user.username));
  } catch {
    personnel = {};
  }
  try {
    contacts = await resolveDbUserContacts(matched.map((user) => user.username));
  } catch {
    contacts = {};
  }
  const owners: YaraneCreateOwner[] = [];
  const byName = new Map<string, YaraneCreateOwner>();
  for (const user of matched) {
    const key = user.username.toLowerCase();
    const label =
      bestPersonName(user.username, personnel[key], user.displayName) || user.username;
    const fold = label.trim();
    if (!fold) continue;
    const contact = (contacts[key] || "").trim();
    const existing = byName.get(fold);
    if (existing) {
      const parts = [...existing.contact.split(" · "), ...contact.split(" · ")]
        .map((part) => part.trim())
        .filter(Boolean);
      existing.contact = [...new Set(parts)].join(" · ");
      continue;
    }
    const owner = { name: fold, contact };
    byName.set(fold, owner);
    owners.push(owner);
  }
  return owners;
}

export function canUseSupply(
  access: EffectiveAccess,
  supplyLocationId: number,
): boolean {
  if (access.allowedSupplyIds === null) return true;
  return access.allowedSupplyIds.includes(Number(supplyLocationId));
}

export function canUseMostamari(
  access: EffectiveAccess,
  typeId: string,
): boolean {
  if (access.allowedMostamariIds === null) return true;
  return access.allowedMostamariIds.includes(typeId);
}

export function filterTypesByAccess<T extends { supplyLocationId: number }>(
  types: T[],
  access: EffectiveAccess,
): T[] {
  if (access.allowedSupplyIds === null) return types;
  const set = new Set(access.allowedSupplyIds);
  return types.filter((t) => set.has(t.supplyLocationId));
}

/** Filter مستمری catalog by PanelUserTypeGrant (typeId = mst-…). */
export function filterMostamariTypesByAccess<T extends { id: string }>(
  types: T[],
  access: EffectiveAccess,
): T[] {
  if (access.allowedMostamariIds === null) return types;
  const set = new Set(access.allowedMostamariIds);
  return types.filter((t) => set.has(t.id));
}

export function catalogTypeOptions(family: DiskFamily, q = ""): AccessTypeRef[] {
  const needle = q.trim().toLowerCase();
  const list =
    family === "mostamari"
      ? MOSTAMARI_ACCESS_TYPES.map((t) => ({
          ...t,
          description: t.description || t.label,
        }))
      : allYaraneRefs();
  if (!needle) return list;
  return list.filter(
    (t) =>
      t.label.toLowerCase().includes(needle) ||
      t.typeId.toLowerCase().includes(needle) ||
      (t.description || "").toLowerCase().includes(needle),
  );
}
