import type { AgentRole } from "@/lib/types";

/**
 * Sole platform admin identity (national code / SSO userName / LiveAgent id).
 * No other account may hold role `admin` in UI or RBAC.
 */
export const PLATFORM_ADMIN_IDS = ["2360141422"] as const;

const PLATFORM_ADMIN_SET = new Set(
  PLATFORM_ADMIN_IDS.map((id) => id.trim().toLowerCase()),
);

export function isPlatformAdminKey(
  value: string | null | undefined,
): boolean {
  const key = String(value || "")
    .trim()
    .toLowerCase();
  return Boolean(key) && PLATFORM_ADMIN_SET.has(key);
}

export function isPlatformAdminIdentity(keys: Array<string | null | undefined>): boolean {
  return keys.some((k) => isPlatformAdminKey(k));
}

/** If someone other than the platform admin is marked admin, demote to agent. */
export function clampToPlatformAdmin(
  role: AgentRole | string | null | undefined,
  identityKeys: Array<string | null | undefined>,
): AgentRole {
  const r = String(role || "viewer").toLowerCase();
  if (r !== "admin") {
    return (["admin", "supervisor", "agent", "viewer"].includes(r)
      ? r
      : "agent") as AgentRole;
  }
  if (isPlatformAdminIdentity(identityKeys)) return "admin";
  return "agent";
}
