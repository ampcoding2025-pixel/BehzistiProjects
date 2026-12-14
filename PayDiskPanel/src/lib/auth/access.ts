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
  replaceUserGrants,
  setAccessEnforced,
  findPanelUser,
} from "@/lib/auth/panel-store";

export type { AccessTypeRef };

export type UserSupplyAccess = {
  username: string;
  dbUserId?: number | null;
  displayName?: string;
  /** @deprecated v1 — migrated into typeRefs */
  supplyLocationIds?: number[];
  typeRefs: AccessTypeRef[];
  canCreate: boolean;
  canApprove: boolean;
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
    })),
    ...YARANE_EXTRA_TYPES.map((t) => ({
      family: "yarane" as const,
      typeId: String(t.supplyLocationId),
      label: `#${t.supplyLocationId} · ${t.shortFa}`,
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
      })),
  };
}

export async function readAccessFile(): Promise<AccessFile> {
  // App DB (ODBC) can hang under NSSM — never block the access page forever.
  const load = (async (): Promise<AccessFile> => {
    const enforced = await getAccessEnforced();
    const users = await listAllAccessUsers();
    return {
      version: 2,
      enforced,
      users: users.map((u) => ({
        username: u.username,
        displayName: u.displayName,
        dbUserId: u.dbUserId ?? null,
        typeRefs: u.typeRefs,
        canCreate: u.canCreate,
        canApprove: u.canApprove,
      })),
    };
  })();

  try {
    return await Promise.race([
      load,
      new Promise<AccessFile>((resolve) =>
        setTimeout(() => resolve(defaultFile()), 8000),
      ),
    ]);
  } catch {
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
      actor: "settings",
      displayName: u.displayName,
      hqUserId: u.username.trim(),
    });
  }
  return readAccessFile();
}

/** Save one user only (App DB) — safe from any HQ target. */
export async function writeOneUserAccess(user: UserSupplyAccess, enforced = true) {
  await setAccessEnforced(!!enforced, "settings");
  await replaceUserGrants(
    user.username.trim(),
    dedupeRefs(user.typeRefs || []),
    {
      canCreate: !!user.canCreate,
      canApprove: !!user.canApprove,
      actor: "settings",
      displayName: user.displayName,
      hqUserId: user.username.trim(),
    },
  );
  return readAccessFile();
}

function dedupeRefs(refs: AccessTypeRef[]): AccessTypeRef[] {
  const map = new Map<string, AccessTypeRef>();
  for (const r of refs) {
    const key = `${r.family}:${r.typeId}`;
    map.set(key, {
      family: r.family === "mostamari" ? "mostamari" : "yarane",
      typeId: String(r.typeId),
      label: String(r.label || r.typeId),
    });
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
  };
  /** Pre-ACL compat only when enforcement is off and user has no grant rows. */
  const unrestrictedCompat: EffectiveAccess = {
    username,
    role,
    allowedSupplyIds: null,
    allowedMostamariIds: null,
    canCreate: role === "operator",
    canApprove: role === "operator",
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

        // Panel user with no type grants → see nothing until admin assigns.
        if (panel && typeRefs.length === 0) {
          return {
            username,
            role,
            allowedSupplyIds: [],
            allowedMostamariIds: [],
            canCreate: false,
            canApprove: false,
          };
        }

        return {
          username,
          role,
          allowedSupplyIds: yarane,
          allowedMostamariIds: mostamari,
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
  if (access.role === "admin") return true;
  const yarane = access.allowedSupplyIds;
  const mostamari = access.allowedMostamariIds;
  if (yarane === null || mostamari === null) return false;
  return yarane.length > 0 || mostamari.length > 0;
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
    family === "mostamari" ? MOSTAMARI_ACCESS_TYPES : allYaraneRefs();
  if (!needle) return list;
  return list.filter(
    (t) =>
      t.label.toLowerCase().includes(needle) ||
      t.typeId.toLowerCase().includes(needle),
  );
}
