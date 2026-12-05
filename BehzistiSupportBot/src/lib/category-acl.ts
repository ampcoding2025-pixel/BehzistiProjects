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
  /** When true, missing mapping means no restricted cats (open). Default true for pilot. */
  openByDefault: boolean;
};

const FILE = path.join(runtimeDir(), "category-acl.json");

const DEFAULT_STORE: CategoryAclStore = {
  openByDefault: true,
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
  try {
    const raw = await readFile(FILE, "utf8");
    const parsed = JSON.parse(raw) as Partial<CategoryAclStore>;
    return {
      openByDefault: parsed.openByDefault !== false,
      users: parsed.users || { ...DEFAULT_STORE.users },
      apps: parsed.apps || { ...DEFAULT_STORE.apps },
    };
  } catch {
    await writeJsonAtomic(FILE, DEFAULT_STORE);
    return structuredClone(DEFAULT_STORE);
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

/** Resolve category allowlist for a chat request. */
export async function resolveCategoryIds(args: {
  user?: AuthUser | null;
  appId?: string;
  explicit?: string[];
}): Promise<string[] | undefined> {
  if (args.explicit?.length) return args.explicit;

  const store = await loadStore();
  const email = norm(args.user?.email);
  const id = norm(args.user?.id);
  const userKey = email || id;
  if (userKey && store.users[userKey]) {
    const cats = store.users[userKey];
    if (cats.includes("*")) return undefined; // unrestricted
    return cats;
  }

  // Also try original casing keys
  if (args.user?.email && store.users[args.user.email]) {
    const cats = store.users[args.user.email];
    if (cats.includes("*")) return undefined;
    return cats;
  }

  const appId = args.appId || "default";
  if (store.apps[appId]) {
    const cats = store.apps[appId];
    if (cats.includes("*")) return undefined;
    return cats;
  }

  return store.openByDefault ? undefined : [];
}
