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
import { getUserOrgNodes } from "@/lib/dept-hierarchy";
import { listAuthSessions } from "@/lib/sso/auth-session";
import {
  approveSsoUser,
  listSsoDirectoryUsers,
  rejectSsoUser,
  upsertSsoDirectoryUser,
} from "@/lib/sso/directory";
import { accessForRole, normalizeRole } from "@/lib/roles";
import type { AgentRole } from "@/lib/types";
import { writeAudit } from "@/lib/audit/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function OPTIONS(req: Request) {
  return corsPreflight(req);
}

export async function GET(req: Request) {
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

  const sessions = await listAuthSessions();
  for (const s of sessions) {
    await upsertSsoDirectoryUser(s.user).catch(() => undefined);
  }
  const directory = await listSsoDirectoryUsers();

  const users = directory.map((d) => {
    const session = sessions.find(
      (s) =>
        s.user.id === d.id ||
        s.user.userName === d.userName ||
        s.user.personalCode === d.personalCode,
    );
    const agent = session
      ? findAgentForUser(session.user, routing.agents)
      : routing.agents.find(
          (a) =>
            a.id === d.key ||
            a.id === d.userName ||
            (a.email || "").toLowerCase() === (d.email || "").toLowerCase(),
        );
    const userKeys = [d.key, agent?.id, d.userName, d.personalCode].filter(
      Boolean,
    ) as string[];
    const orgLevels = routing.departments.flatMap((dept) =>
      getUserOrgNodes(dept, userKeys).map((n) => ({
        departmentId: dept.id,
        departmentName: dept.name,
        orgNodeId: n.id,
        orgNodeName: n.name,
        title: n.title || null,
      })),
    );
    return {
      sessionId: session?.sessionId || null,
      loggedInAt: d.lastLoginAt,
      updatedAt: d.lastLoginAt,
      approvalStatus: d.approvalStatus,
      onboardingComplete: d.onboardingComplete,
      departmentId: d.departmentId || d.requestedDepartmentId || null,
      orgLevels,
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
            access: agent.access,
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
      agents: routing.agents.filter((a) => !a.deleted),
      departments: routing.departments,
      teams: routing.teams,
    }),
  );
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
    const role = normalizeRole(body.role) as AgentRole;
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
    const role = normalizeRole(body.role) as AgentRole;
    const departmentId =
      typeof body.departmentId === "string" ? body.departmentId : undefined;
    if (!key) {
      return withCors(
        NextResponse.json({ error: "key required" }, { status: 400 }),
      );
    }
    const directory = await approveSsoUser(key, {
      role,
      departmentId,
      by: auth.session?.user.displayName || auth.session?.user.email,
    });
    const dept =
      departmentId ||
      directory.departmentId ||
      routing.departments[0]?.id ||
      "";
    const team =
      routing.teams.find((t) => t.departmentId === dept) || routing.teams[0];
    if (dept && team) {
      await upsertAgent({
        id: directory.key,
        name: directory.displayName,
        departmentId: dept,
        teamId: team.id,
        email: directory.email || `${directory.key}@behzisti.local`,
        online: true,
        role,
        access: accessForRole(role),
      });
    }
    await writeAudit({
      action: "admin.user_approve",
      actorId: auth.session?.user.id,
      actorName: auth.session?.user.displayName,
      resourceType: "sso_user",
      resourceId: directory.key,
      outcome: "ok",
      meta: { role, departmentId: dept },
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
