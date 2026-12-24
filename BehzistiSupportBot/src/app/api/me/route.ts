import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/http/authz";
import { withCors as applyCors, corsPreflight } from "@/lib/http/cors";
import {
  approveSsoUser,
  getSsoDirectoryUser,
  ssoAclKey,
  upsertSsoDirectoryUser,
} from "@/lib/sso/directory";
import { getRoutingStore } from "@/lib/routing";
import { syncApprovedUsersIntoRouting } from "@/lib/approved-agent-sync";
import { buildOperatorContext, findAgentForUser } from "@/lib/operator-authz";
import { accessForRole, roleShareGrantsAccess } from "@/lib/roles";
import { clampToPlatformAdmin } from "@/lib/platform-admin";
import { listUploads } from "@/lib/knowledge-uploads";
import type { AgentRole } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function OPTIONS(req: Request) {
  return corsPreflight(req);
}

export async function GET(req: Request) {
  const withCors = (res: NextResponse) => applyCors(req, res);
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.error;
  const lite = new URL(req.url).searchParams.get("lite") === "1";

  const user = auth.session?.user;
  if (!user) {
    if (auth.bypassed) {
      if (lite) {
        return withCors(
          NextResponse.json({
            ok: true,
            needsOnboarding: false,
            needsApproval: false,
            isApproved: true,
            isRejected: false,
            bypassed: true,
          }),
        );
      }
      const routing = await getRoutingStore();
      return withCors(
        NextResponse.json({
          ok: true,
          user: null,
          directory: null,
          agent: null,
          access: accessForRole("admin"),
          departments: routing.departments,
          teams: routing.teams,
          myDepartments: routing.departments.map((d) => ({
            id: d.id,
            name: d.name,
            primary: false,
          })),
          myTeams: routing.teams.map((t) => ({
            id: t.id,
            name: t.name,
            departmentName:
              routing.departments.find((d) => d.id === t.departmentId)?.name,
            isAdmin: true,
            linkedDepartmentNames: (t.linkedDepartmentIds || [])
              .map(
                (id) =>
                  routing.departments.find((d) => d.id === id)?.name || id,
              )
              .filter(Boolean),
          })),
          needsOnboarding: false,
          needsApproval: false,
          isApproved: true,
          isRejected: false,
          bypassed: true,
        }),
      );
    }
    return withCors(NextResponse.json({ error: "NO_USER" }, { status: 401 }));
  }

  let directory = await getSsoDirectoryUser(ssoAclKey(user));
  if (!directory) {
    directory = await upsertSsoDirectoryUser(user);
  }

  if (directory.approvalStatus === "approved") {
    await syncApprovedUsersIntoRouting().catch((err) => {
      console.error("[api/me] approved agent sync failed", err);
    });
  }

  const routing = await getRoutingStore();
  const op = buildOperatorContext(auth, routing.agents);
  const agent = findAgentForUser(user, routing.agents);

  // Pre-provisioned operators stay approved without re-onboarding.
  if (
    agent &&
    directory.approvalStatus !== "approved" &&
    directory.approvalStatus !== "rejected"
  ) {
    directory = await approveSsoUser(directory.key, {
      role: agent.role,
      departmentId: agent.departmentId,
      by: "system:existing-agent",
    });
  }

  if (lite) {
    return withCors(
      NextResponse.json({
        ok: true,
        needsOnboarding: directory.approvalStatus === "pending_onboarding",
        needsApproval: directory.approvalStatus === "pending_approval",
        isApproved:
          directory.approvalStatus === "approved" || Boolean(auth.bypassed),
        isRejected: directory.approvalStatus === "rejected",
        bypassed: Boolean(auth.bypassed),
      }),
    );
  }

  const key = ssoAclKey(user);
  const agentId = agent?.id || key;

  const uploads = await listUploads();
  const roleByAgentId = new Map(
    routing.agents.filter((a) => !a.deleted).map((a) => [a.id, a]),
  );

  const myTeams = routing.teams
    .filter((t) => {
      const members = t.memberIds || [];
      const admins = t.adminIds || [];
      return (
        t.id === agent?.teamId ||
        members.includes(agentId) ||
        members.includes(key) ||
        admins.includes(agentId) ||
        admins.includes(key)
      );
    })
    .map((t) => {
      const admins = new Set(t.adminIds || []);
      const memberIds = Array.from(
        new Set([...(t.memberIds || []), ...(t.adminIds || [])]),
      );
      // Include agents assigned to this team even if memberIds sparse
      for (const a of routing.agents) {
        if (!a.deleted && a.teamId === t.id) memberIds.push(a.id);
      }
      const uniqueMemberIds = Array.from(new Set(memberIds));
      const members = uniqueMemberIds.map((id) => {
        const a = roleByAgentId.get(id);
        return {
          id,
          name: a?.name || id,
          role: (a?.role || "viewer") as AgentRole,
          isAdmin: admins.has(id),
          online: Boolean(a?.online),
        };
      });

      const canUseTeamFiles =
        uniqueMemberIds.includes(agentId) ||
        uniqueMemberIds.includes(key) ||
        admins.has(agentId) ||
        admins.has(key) ||
        Boolean(auth.bypassed);

      const docs = canUseTeamFiles
        ? uploads
            .filter((item) => {
              const owner = (item.ownerId || "").toLowerCase();
              if (owner === agentId.toLowerCase() || owner === key.toLowerCase()) {
                // Own uploads shown if shared to this team or unshared draft on primary
                return (item.shares || []).some(
                  (s) => s.type === "team" && s.id === t.id,
                );
              }
              return (item.shares || []).some(
                (s) =>
                  (s.type === "team" && s.id === t.id) ||
                  (s.type === "department" &&
                    (s.id === t.departmentId ||
                      (t.linkedDepartmentIds || []).includes(s.id))) ||
                  (s.type === "user" &&
                    (s.id === key || s.id === agentId)) ||
                  (s.type === "role" &&
                    roleShareGrantsAccess(agent?.role, s.id)),
              );
            })
            .map((item) => ({
              id: item.id,
              title: item.title,
              source: item.source,
              status: item.governance?.status || "draft",
              ownerId: item.ownerId,
              canUse: true,
            }))
        : [];

      return {
        id: t.id,
        name: t.name,
        departmentName:
          routing.departments.find((d) => d.id === t.departmentId)?.name,
        isAdmin: admins.has(agentId) || admins.has(key),
        linkedDepartmentNames: (t.linkedDepartmentIds || [])
          .map(
            (id) => routing.departments.find((d) => d.id === id)?.name || id,
          )
          .filter(Boolean),
        memberCount: members.length,
        members,
        docs,
        canUseFiles: canUseTeamFiles,
      };
    });

  const deptIds = new Set<string>();
  if (agent?.departmentId) deptIds.add(agent.departmentId);
  if (directory.departmentId) deptIds.add(directory.departmentId);
  if (directory.requestedDepartmentId) {
    deptIds.add(directory.requestedDepartmentId);
  }
  for (const t of myTeams) {
    const full = routing.teams.find((x) => x.id === t.id);
    if (full?.departmentId) deptIds.add(full.departmentId);
    for (const lid of full?.linkedDepartmentIds || []) deptIds.add(lid);
  }
  for (const d of routing.departments) {
    if ((d.memberIds || []).includes(agentId) || (d.memberIds || []).includes(key)) {
      deptIds.add(d.id);
    }
  }

  const primaryDeptId =
    agent?.departmentId || directory.departmentId || directory.requestedDepartmentId;
  const myDepartments = routing.departments
    .filter((d) => deptIds.has(d.id))
    .map((d) => ({
      id: d.id,
      name: d.name,
      primary: d.id === primaryDeptId,
    }));

  const identityKeys = [
    directory.key,
    user.userName,
    user.nationalCode,
    user.personalCode,
    user.id,
    agent?.id,
  ];
  const safeDirectoryRole = directory.assignedRole
    ? clampToPlatformAdmin(directory.assignedRole, identityKeys)
    : directory.assignedRole;
  const safeAgentRole = agent
    ? clampToPlatformAdmin(agent.role, identityKeys)
    : null;
  const effectiveRole =
    directory.approvalStatus === "approved" && safeDirectoryRole
      ? safeDirectoryRole
      : safeAgentRole || safeDirectoryRole || null;
  const effectiveAccess = effectiveRole
    ? accessForRole(effectiveRole)
    : op.access;

  return withCors(
    NextResponse.json({
      ok: true,
      user: {
        id: user.id,
        userName: user.userName,
        displayName: user.displayName,
        email: user.email,
        personalCode: user.personalCode,
      },
      directory: {
        ...directory,
        assignedRole: safeDirectoryRole,
      },
      agent: agent
        ? {
            id: agent.id,
            role: safeAgentRole || agent.role,
            departmentId: agent.departmentId,
            teamId: agent.teamId,
          }
        : null,
      access: effectiveAccess,
      departments: routing.departments,
      teams: routing.teams,
      myDepartments,
      myTeams,
      needsOnboarding: directory.approvalStatus === "pending_onboarding",
      needsApproval: directory.approvalStatus === "pending_approval",
      isApproved:
        directory.approvalStatus === "approved" || Boolean(auth.bypassed),
      isRejected: directory.approvalStatus === "rejected",
      bypassed: Boolean(auth.bypassed),
    }),
  );
}
