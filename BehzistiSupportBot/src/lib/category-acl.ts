import { mkdir, readFile } from "fs/promises";
import path from "path";
import { writeJsonAtomic, runtimeDir } from "@/lib/persist/atomic";
import type { AuthUser } from "@/lib/sso/types";

/**
 * Category ACL for permission-aware retrieval (P1-04).
 * - users[email|id] → allowed categoryIds (`*` = all)
 * - apps[appId] → default categories when user has no mapping
 */
export type CategoryAclStore = {
  users: Record<string, string[]>;
  apps: Record<string, string[]>;
  /**
   * When true, missing user/app mapping means unrestricted categories.
   * Phase 2 default: false (deny-by-default).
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
  await writeJsonAtomic(FILE, store);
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

/** Resolve category allowlist for a chat request. */
export async function resolveCategoryIds(args: {
  user?: AuthUser | null;
  appId?: string;
  explicit?: string[];
}): Promise<string[] | undefined> {
  if (args.explicit?.length) return args.explicit;

  const store = await loadStore();
  const cats = lookupUserCats(store, [
    args.user?.email,
    args.user?.userName,
    args.user?.personalCode,
    args.user?.nationalCode,
    args.user?.id,
  ]);
  if (cats) {
    if (cats.includes("*")) return undefined; // unrestricted
    return cats;
  }

  const appId = args.appId || "default";
  if (store.apps[appId]) {
    const appCats = store.apps[appId];
    if (appCats.includes("*")) return undefined;
    return appCats;
  }

  return store.openByDefault ? undefined : [];
}
