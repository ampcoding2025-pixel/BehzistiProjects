import { buildOperatorContext } from "@/lib/operator-authz";
import { getRoutingStore } from "@/lib/routing";
import { ssoAclKey } from "@/lib/sso/directory";
import type { AuthSessionRecord } from "@/lib/sso/types";
import type { UploadVisibilityPrincipal } from "@/lib/knowledge-uploads";

/**
 * Build RAG upload ACL principal from an optional SSO session.
 * Mirrors /api/knowledge/upload list visibility (role hierarchy, teams, depts).
 */
export async function resolveUploadVisibility(
  authSession: AuthSessionRecord | null | undefined,
  opts?: { bypassed?: boolean },
): Promise<UploadVisibilityPrincipal | null> {
  if (!authSession?.user && !opts?.bypassed) return null;

  const routing = await getRoutingStore();
  const op = buildOperatorContext(
    { session: authSession ?? null, bypassed: Boolean(opts?.bypassed) },
    routing.agents,
  );

  // مدیر sees the full catalog; other roles use hierarchy in listUploadsVisibleTo.
  if (op.bypassed || opts?.bypassed || op.agent?.role === "admin") {
    const key = authSession?.user
      ? ssoAclKey(authSession.user)
      : op.agent?.id || "bypass";
    return {
      userKey: key,
      seeAllUploads: true,
      role: op.agent?.role || "admin",
      departments: routing.departments,
    };
  }

  if (!authSession?.user) return null;

  const key = ssoAclKey(authSession.user);

  const teamIds = routing.teams
    .filter(
      (t) =>
        (t.memberIds || []).includes(key) ||
        (t.adminIds || []).includes(key) ||
        t.id === op.agent?.teamId,
    )
    .map((t) => t.id);
  const departmentIds = Array.from(
    new Set(
      [
        op.agent?.departmentId,
        ...routing.teams
          .filter((t) => teamIds.includes(t.id))
          .flatMap((t) => [t.departmentId, ...(t.linkedDepartmentIds || [])]),
      ].filter(Boolean) as string[],
    ),
  );

  return {
    userKey: key,
    userKeys: [key, op.agent?.id || ""].filter(Boolean),
    role: op.agent?.role,
    departmentIds,
    teamIds,
    departments: routing.departments,
  };
}
