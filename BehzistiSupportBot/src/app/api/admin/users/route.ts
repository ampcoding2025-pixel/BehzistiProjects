import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/http/authz";
import { withCors as applyCors, corsPreflight } from "@/lib/http/cors";
import {
  buildOperatorContext,
  ensureAgentForSsoUser,
  findAgentForUser,
  hasPermission,
} from "@/lib/operator-authz";
import {
  assignUserToOrgLevel,
  getRoutingStore,
  upsertAgent,
} from "@/lib/routing";
import {
  provisionApprovedUserAgent,
  syncApprovedUsersIntoRouting,
} from "@/lib/approved-agent-sync";
import { getUserOrgNodes } from "@/lib/dept-hierarchy";
import { listAuthSessions } from "@/lib/sso/auth-session";
import {
  approveSsoUser,
  getSsoDirectoryUser,
  listSsoDirectoryUsers,
  rejectSsoUser,
  ssoAclKey,
  upsertSsoDirectoryUser,
} from "@/lib/sso/directory";
import { accessForRole, normalizeRole } from "@/lib/roles";
import { clampToPlatformAdmin } from "@/lib/platform-admin";
import type { AgentRole } from "@/lib/types";
import { writeAudit } from "@/lib/audit/log";
import {
  getCategoryAclStore,
  setUserAclEnforced,
} from "@/lib/category-acl";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function OPTIONS(req: Request) {
  return corsPreflight(req);
}

export async function GET(req: Request) {
  const withCors = (res: NextResponse) => applyCors(req, res);
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.error;

    const routing = await getRoutingStore();
    const op = buildOperatorContext(auth, routing.agents);
    const allowed =
      op.bypassed ||
      hasPermission(op, "manageUsers") ||
      op.agent?.role === "admin";
    if (!allowed) {
      return withCors(
        NextResponse.json({ error: "FORBIDDEN_MANAGE_USERS" }, { status: 403 }),
      );
    }

    await syncApprovedUsersIntoRouting();

    // Sync missing local users only (avoid rewriting every SSO session on each load).
    try {
      const { listLocalUsersPublic } = await import("@/lib/local-auth/users");
      const { getSsoDirectoryUser, ssoAclKey } = await import(
        "@/lib/sso/directory"
      );
      const locals = await listLocalUsersPublic();
      for (const local of locals) {
        const authUser = {
          id: local.id,
          userName: local.username,
          displayName: local.displayName,
          email: `${local.username}@local.behzisti`,
          loginMethod: "local" as const,
          loggedInAt: new Date().toISOString(),
        };
        const existing = await getSsoDirectoryUser(ssoAclKey(authUser));
        if (!existing) {
          await upsertSsoDirectoryUser(authUser).catch(() => undefined);
        }
      }
    } catch (syncErr) {
      console.warn("[admin/users] local sync skipped", syncErr);
    }

    const [directory, sessions, aclStore, routingAfterSync] = await Promise.all([
      listSsoDirectoryUsers(),
      listAuthSessions().catch(() => []),
      getCategoryAclStore(),
      getRoutingStore(),
    ]);
    routing.agents = routingAfterSync.agents;
    routing.teams = routingAfterSync.teams;
    routing.departments = routingAfterSync.departments;

    function aclEnforcedFor(candidates: Array<string | undefined | null>): boolean {
      const map = aclStore.aclEnforced || {};
      for (const raw of candidates) {
        if (!raw) continue;
        if (Object.prototype.hasOwnProperty.call(map, raw)) return Boolean(map[raw]);
        const n = raw.trim().toLowerCase();
        const hit = Object.entries(map).find(([k]) => k.trim().toLowerCase() === n);
        if (hit) return Boolean(hit[1]);
      }
      return false;
    }

    const users = directory.map((d) => {
      const session = sessions.find(
        (s) =>
          Boolean(d.id && s.user.id === d.id) ||
          Boolean(d.userName && s.user.userName && s.user.userName === d.userName) ||
          Boolean(
            d.personalCode &&
              s.user.personalCode &&
              s.user.personalCode === d.personalCode,
          ),
      );
      const agent = session
        ? findAgentForUser(session.user, routing.agents)
        : routing.agents.find(
            (a) =>
              !a.deleted &&
              (a.id === d.key ||
                a.id === d.userName ||
                (a.email || "").toLowerCase() === (d.email || "").toLowerCase()),
          );
      const userKeys = [d.key, agent?.id, d.userName, d.personalCode].filter(
        Boolean,
      ) as string[];
      let orgLevels: Array<{
        departmentId: string;
        departmentName: string;
        orgNodeId: string;
        orgNodeName: string;
        title: string | null;
      }> = [];
      try {
        orgLevels = routing.departments.flatMap((dept) =>
          getUserOrgNodes(dept, userKeys).map((n) => ({
            departmentId: dept.id,
            departmentName: dept.name,
            orgNodeId: n.id,
            orgNodeName: n.name,
            title: n.title || null,
          })),
        );
      } catch {
        orgLevels = [];
      }
      return {
        sessionId: session?.sessionId || null,
        loggedInAt: d.lastLoginAt,
        updatedAt: d.lastLoginAt,
        approvalStatus: d.approvalStatus,
        onboardingComplete: d.onboardingComplete,
        departmentId: d.departmentId || d.requestedDepartmentId || null,
        requestedRole: d.requestedRole || null,
        assignedRole: d.assignedRole || null,
        orgLevels,
        /** When true, category ACL applies; when false, all knowledge sources. */
        aclEnforced: aclEnforcedFor([
          d.key,
          d.userName,
          d.personalCode,
          d.email,
          d.id,
          agent?.id,
        ]),
        user: {
          id: d.id,
          userName: d.userName,
          personalCode: d.personalCode,
          nationalCode: d.nationalCode,
          displayName: d.displayName,
          email: d.email,
          key: d.key,
        },
        agent: agent
          ? {
              id: agent.id,
              name: agent.name,
              role: agent.role,
              departmentId: agent.departmentId,
              teamId: agent.teamId,
              online: agent.online,
            }
          : null,
      };
    });

    return withCors(
      NextResponse.json({
        ok: true,
        users,
        departments: routing.departments.map((d) => ({
          id: d.id,
          name: d.name,
        })),
        teams: routing.teams.map((t) => ({
          id: t.id,
          name: t.name,
          departmentId: t.departmentId,
        })),
      }),
    );
  } catch (error) {
    console.error("[admin/users GET]", error);
    return withCors(
      NextResponse.json(
        {
          error: "ADMIN_USERS_LOAD_FAILED",
          detail: error instanceof Error ? error.message : "unknown",
        },
        { status: 500 },
      ),
    );
  }
}

export async function POST(req: Request) {
  const withCors = (res: NextResponse) => applyCors(req, res);
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.error;

  const routing = await getRoutingStore();
  const op = buildOperatorContext(auth, routing.agents);
  const allowed =
    op.bypassed ||
    hasPermission(op, "manageUsers") ||
    op.agent?.role === "admin";
  if (!allowed) {
    return withCors(
      NextResponse.json({ error: "FORBIDDEN_MANAGE_USERS" }, { status: 403 }),
    );
  }

  const body = (await req.json()) as Record<string, unknown>;
  const action = String(body.action || "");

  if (action === "ensure_and_set_role") {
    const userId = typeof body.userId === "string" ? body.userId : "";
    if (!userId) {
      return withCors(
        NextResponse.json({ error: "userId required" }, { status: 400 }),
      );
    }
    const sessions = await listAuthSessions();
    const session = sessions.find((s) => s.user.id === userId);
    if (!session) {
      return withCors(
        NextResponse.json({ error: "USER_SESSION_NOT_FOUND" }, { status: 404 }),
      );
    }
    const role = clampToPlatformAdmin(normalizeRole(body.role), [
      session.user.userName,
      session.user.nationalCode,
      session.user.personalCode,
      session.user.id,
    ]);
    let agent = findAgentForUser(session.user, routing.agents);
    if (!agent) {
      agent = await ensureAgentForSsoUser(session.user, { defaultRole: role });
    } else {
      const next = await upsertAgent({
        id: agent.id,
        name: agent.name,
        departmentId: agent.departmentId,
        teamId: agent.teamId,
        email: agent.email,
        online: agent.online,
        role,
        access: accessForRole(role),
      });
      agent = next.agents.find((a) => a.id === agent!.id) || agent;
    }

    const directoryUser = await getSsoDirectoryUser(ssoAclKey(session.user));
    if (directoryUser) {
      await approveSsoUser(directoryUser.key, {
        role,
        departmentId: agent.departmentId,
        by: auth.session?.user.displayName || auth.session?.user.email,
      });
    }

    await writeAudit({
      action: "admin.user_role",
      actorId: auth.session?.user.id,
      actorName: auth.session?.user.displayName,
      resourceType: "live_agent",
      resourceId: agent.id,
      outcome: "ok",
      meta: { role, ssoUserId: userId },
    }).catch(() => undefined);

    return withCors(NextResponse.json({ ok: true, agent }));
  }

  if (action === "approve_user") {
    const key = typeof body.key === "string" ? body.key : "";
    const departmentId =
      typeof body.departmentId === "string" ? body.departmentId : undefined;
    if (!key) {
      return withCors(
        NextResponse.json({ error: "key required" }, { status: 400 }),
      );
    }
    const role = clampToPlatformAdmin(normalizeRole(body.role), [key]);
    const directory = await approveSsoUser(key, {
      role,
      departmentId,
      by: auth.session?.user.displayName || auth.session?.user.email,
    });
    const safeRole = directory.assignedRole || role;
    const dept =
      departmentId ||
      directory.departmentId ||
      directory.requestedDepartmentId ||
      routing.departments[0]?.id ||
      "";
    try {
      await provisionApprovedUserAgent(directory, safeRole, dept);
    } catch (provisionErr) {
      const detail =
        provisionErr instanceof Error ? provisionErr.message : "agent_provision_failed";
      await writeAudit({
        action: "admin.user_approve",
        actorId: auth.session?.user.id,
        actorName: auth.session?.user.displayName,
        resourceType: "sso_user",
        resourceId: directory.key,
        outcome: "error",
        detail,
        meta: { role: safeRole, departmentId: dept },
      }).catch(() => undefined);
      return withCors(
        NextResponse.json(
          { error: "AGENT_PROVISION_FAILED", detail },
          { status: 500 },
        ),
      );
    }
    await writeAudit({
      action: "admin.user_approve",
      actorId: auth.session?.user.id,
      actorName: auth.session?.user.displayName,
      resourceType: "sso_user",
      resourceId: directory.key,
      outcome: "ok",
      meta: { role: safeRole, departmentId: dept },
    }).catch(() => undefined);
    return withCors(NextResponse.json({ ok: true, directory }));
  }

  if (action === "reject_user") {
    const key = typeof body.key === "string" ? body.key : "";
    const reason = typeof body.reason === "string" ? body.reason : undefined;
    if (!key) {
      return withCors(
        NextResponse.json({ error: "key required" }, { status: 400 }),
      );
    }
    const directory = await rejectSsoUser(key, {
      reason,
      by: auth.session?.user.displayName,
    });
    return withCors(NextResponse.json({ ok: true, directory }));
  }

  if (action === "set_acl_enforced") {
    const key = typeof body.key === "string" ? body.key.trim() : "";
    const enforced = Boolean(body.enforced);
    if (!key) {
      return withCors(
        NextResponse.json({ error: "key required" }, { status: 400 }),
      );
    }
    const store = await setUserAclEnforced(key, enforced);
    await writeAudit({
      action: "admin.user_acl_enforced",
      actorId: auth.session?.user.id,
      actorName: auth.session?.user.displayName,
      resourceType: "sso_user",
      resourceId: key,
      outcome: "ok",
      meta: { aclEnforced: enforced },
    }).catch(() => undefined);
    return withCors(
      NextResponse.json({
        ok: true,
        key,
        aclEnforced: enforced,
        categories: store.users[key] || [],
      }),
    );
  }

  if (action === "assign_org_level") {
    const key = typeof body.key === "string" ? body.key.trim() : "";
    const departmentId =
      typeof body.departmentId === "string" ? body.departmentId.trim() : "";
    const orgNodeIdRaw = body.orgNodeId;
    const orgNodeId =
      orgNodeIdRaw === null || orgNodeIdRaw === ""
        ? null
        : typeof orgNodeIdRaw === "string"
          ? orgNodeIdRaw.trim()
          : null;
    if (!key || !departmentId) {
      return withCors(
        NextResponse.json(
          { error: "key and departmentId required" },
          { status: 400 },
        ),
      );
    }
    try {
      const next = await assignUserToOrgLevel({
        userKey: key,
        departmentId,
        orgNodeId,
      });
      const dept = next.departments.find((d) => d.id === departmentId);
      const node = orgNodeId
        ? (dept?.orgTree || []).find((n) => n.id === orgNodeId)
        : null;
      await writeAudit({
        action: "admin.user_org_level",
        actorId: auth.session?.user.id,
        actorName: auth.session?.user.displayName,
        resourceType: "sso_user",
        resourceId: key,
        outcome: "ok",
        meta: {
          departmentId,
          orgNodeId: orgNodeId || null,
          orgNodeName: node?.name || null,
        },
      }).catch(() => undefined);
      return withCors(
        NextResponse.json({
          ok: true,
          departmentId,
          orgNodeId,
          orgNode: node || null,
        }),
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : "assign_failed";
      const status =
        msg === "DEPARTMENT_NOT_FOUND" || msg === "ORG_NODE_NOT_FOUND"
          ? 404
          : 400;
      return withCors(NextResponse.json({ error: msg }, { status }));
    }
  }

  return withCors(
    NextResponse.json({ error: "unknown_action" }, { status: 400 }),
  );
}
