import { mkdir, readFile } from "fs/promises";
import path from "path";
import { writeJsonAtomic, runtimeDir } from "@/lib/persist/atomic";
import type { AuthUser } from "@/lib/sso/types";

/**
 * Category ACL for permission-aware retrieval (P1-04).
 * - users[email|id] → allowed categoryIds (`*` = all)
 * - apps[appId] → default categories when user has no mapping
 * - aclEnforced[key] → when true, apply users/apps ACL; when false/absent, all sources
 */
export type CategoryAclStore = {
  users: Record<string, string[]>;
  apps: Record<string, string[]>;
  /**
   * Per-user ACL switch (keyed like `users`).
   * - true  → enforce category allowlist
   * - false / missing → full access to all knowledge sources
   */
  aclEnforced?: Record<string, boolean>;
  /**
   * When true, missing user/app mapping means unrestricted categories.
   * Phase 2 default: false (deny-by-default) — only applies when ACL is enforced.
   */
  openByDefault: boolean;
};

const FILE = path.join(runtimeDir(), "category-acl.json");

function envOpenByDefault(): boolean | null {
  const raw = (process.env.ACL_OPEN_BY_DEFAULT || "").trim().toLowerCase();
  if (!raw) return null;
  if (raw === "1" || raw === "true" || raw === "yes") return true;
  if (raw === "0" || raw === "false" || raw === "no") return false;
  return null;
}

const DEFAULT_STORE: CategoryAclStore = {
  openByDefault: false,
  users: {
    "mock.manager@behzisti.local": ["*"],
    "mock.agent@behzisti.local": ["it", "faq", "circular", "law", "social"],
  },
  apps: {
    default: ["faq", "circular", "law", "social"],
    paydisk: ["paydisk", "faq"],
    "behzisti-portal": ["*"],
  },
  aclEnforced: {},
};

async function loadStore(): Promise<CategoryAclStore> {
  await mkdir(runtimeDir(), { recursive: true });
  const envDefault = envOpenByDefault();
  try {
    const raw = await readFile(FILE, "utf8");
    const parsed = JSON.parse(raw) as Partial<CategoryAclStore>;
    const openByDefault =
      envDefault != null
        ? envDefault
        : typeof parsed.openByDefault === "boolean"
          ? parsed.openByDefault
          : false;
    return {
      openByDefault,
      users: parsed.users || { ...DEFAULT_STORE.users },
      apps: parsed.apps || { ...DEFAULT_STORE.apps },
      aclEnforced:
        parsed.aclEnforced && typeof parsed.aclEnforced === "object"
          ? parsed.aclEnforced
          : {},
    };
  } catch {
    const seed = {
      ...structuredClone(DEFAULT_STORE),
      openByDefault: envDefault != null ? envDefault : false,
    };
    await writeJsonAtomic(FILE, seed);
    return seed;
  }
}

export async function getCategoryAclStore(): Promise<CategoryAclStore> {
  return loadStore();
}

export async function saveCategoryAclStore(store: CategoryAclStore): Promise<void> {
  await writeJsonAtomic(FILE, {
    openByDefault: store.openByDefault,
    users: store.users || {},
    apps: store.apps || {},
    aclEnforced: store.aclEnforced || {},
  });
}

function norm(value?: string | null): string {
  return (value || "").trim().toLowerCase();
}

function lookupUserCats(
  store: CategoryAclStore,
  candidates: Array<string | undefined | null>,
): string[] | null {
  for (const raw of candidates) {
    if (!raw) continue;
    if (store.users[raw]) return store.users[raw];
    const n = norm(raw);
    const hit = Object.entries(store.users).find(([k]) => norm(k) === n);
    if (hit) return hit[1];
  }
  return null;
}

function lookupAclEnforced(
  store: CategoryAclStore,
  candidates: Array<string | undefined | null>,
): boolean | null {
  const map = store.aclEnforced || {};
  for (const raw of candidates) {
    if (!raw) continue;
    if (Object.prototype.hasOwnProperty.call(map, raw)) return Boolean(map[raw]);
    const n = norm(raw);
    const hit = Object.entries(map).find(([k]) => norm(k) === n);
    if (hit) return Boolean(hit[1]);
  }
  return null;
}

/** Canonical key to store ACL flags under (prefer username / personal code). */
export function aclUserKey(user: {
  key?: string;
  userName?: string;
  personalCode?: string;
  email?: string;
  id?: string;
}): string {
  return (
    String(user.key || user.userName || user.personalCode || user.email || user.id || "")
      .trim() || ""
  );
}

/**
 * ACL switch for a user.
 * false / missing → full access to all sources
 * true → enforce category allowlist
 */
export async function isUserAclEnforced(
  candidates: Array<string | undefined | null>,
): Promise<boolean> {
  const store = await loadStore();
  return lookupAclEnforced(store, candidates) === true;
}

export async function setUserAclEnforced(
  key: string,
  enforced: boolean,
): Promise<CategoryAclStore> {
  const store = await loadStore();
  const k = key.trim();
  if (!k) throw new Error("key required");
  const aclEnforced = { ...(store.aclEnforced || {}) };
  aclEnforced[k] = enforced;
  // When turning ACL on with no categories yet, seed app defaults (not empty deny).
  const users = { ...store.users };
  if (enforced) {
    const existing = users[k];
    if (!existing || existing.length === 0) {
      const defaults = store.apps["behzisti-portal"] ||
        store.apps.default || ["faq", "circular", "law", "social"];
      users[k] = defaults.includes("*")
        ? ["faq", "circular", "law", "social"]
        : [...defaults];
    }
  }
  const next: CategoryAclStore = { ...store, users, aclEnforced };
  await saveCategoryAclStore(next);
  return next;
}

/** Resolve category allowlist for a chat request. */
export async function resolveCategoryIds(args: {
  user?: AuthUser | null;
  appId?: string;
  explicit?: string[];
  /** When true, skip ACL (admin / bypass). */
  unrestricted?: boolean;
}): Promise<string[] | undefined> {
  if (args.unrestricted) return undefined;
  if (args.explicit?.length) return args.explicit;

  const store = await loadStore();
  const candidates = [
    args.user?.userName,
    args.user?.personalCode,
    args.user?.nationalCode,
    args.user?.email,
    args.user?.id,
  ];

  // Per-user ACL switch: off/missing → all sources
  const enforced = lookupAclEnforced(store, candidates);
  if (enforced !== true) return undefined;

  const cats = lookupUserCats(store, candidates);
  if (cats) {
    if (cats.includes("*")) return undefined;
    if (cats.length === 0) {
      /* fall through to app defaults */
    } else {
      return cats;
    }
  }

  const appId = args.appId || "default";
  if (store.apps[appId]) {
    const appCats = store.apps[appId];
    if (appCats.includes("*")) return undefined;
    return appCats;
  }

  return store.openByDefault ? undefined : [];
}
