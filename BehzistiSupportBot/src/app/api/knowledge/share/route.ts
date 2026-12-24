import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/http/authz";
import { withCors as applyCors, corsPreflight } from "@/lib/http/cors";
import { writeAudit } from "@/lib/audit/log";
import {
  getUploadById,
  setUploadShares,
} from "@/lib/knowledge-uploads";
import type { KnowledgeShareTarget } from "@/lib/types";
import {
  buildOperatorContext,
  findAgentForUser,
} from "@/lib/operator-authz";
import { getRoutingStore } from "@/lib/routing";
import {
  listSsoDirectoryUsers,
  ssoAclKey,
} from "@/lib/sso/directory";
import { AGENT_ROLES } from "@/lib/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function OPTIONS(req: Request) {
  return corsPreflight(req);
}

function canShareUpload(
  ownerId: string | undefined,
  key: string,
  teamAdminOf: Set<string>,
  isAdmin: boolean,
): boolean {
  if (isAdmin) return true;
  if (ownerId && ownerId.toLowerCase() === key.toLowerCase()) return true;
  // Team admins can share team-owned uploads they administer
  return teamAdminOf.size > 0 && Boolean(ownerId);
}

export async function GET(req: Request) {
  const withCors = (res: NextResponse) => applyCors(req, res);
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.error;

  const url = new URL(req.url);
  const q = (url.searchParams.get("q") || "").trim().toLowerCase();
  const kind = (url.searchParams.get("kind") || "").trim().toLowerCase();
  const filterRole = (url.searchParams.get("role") || "").trim().toLowerCase();
  const filterDept = (url.searchParams.get("departmentId") || "").trim();
  const filterTeam = (url.searchParams.get("teamId") || "").trim();
  const peopleOnly = kind === "people" || kind === "user";
  const routing = await getRoutingStore();
  const directory = await listSsoDirectoryUsers();

  const agentByKey = new Map(
    routing.agents
      .filter((a) => !a.deleted)
      .flatMap((a) => {
        const entries: Array<[string, (typeof routing.agents)[0]]> = [
          [a.id.toLowerCase(), a],
        ];
        if (a.email) entries.push([a.email.toLowerCase(), a]);
        return entries;
      }),
  );

  const users = directory
    .filter((u) => u.approvalStatus === "approved")
    .filter((u) => {
      const role = (u.assignedRole || "").toLowerCase();
      const agent =
        agentByKey.get(u.key.toLowerCase()) ||
        agentByKey.get((u.userName || "").toLowerCase()) ||
        agentByKey.get((u.email || "").toLowerCase());
      if (filterRole && role !== filterRole && agent?.role !== filterRole) {
        return false;
      }
      if (filterDept) {
        const deptOk =
          u.departmentId === filterDept ||
          agent?.departmentId === filterDept;
        if (!deptOk) return false;
      }
      if (filterTeam) {
        const inTeam =
          agent?.teamId === filterTeam ||
          routing.teams.some(
            (t) =>
              t.id === filterTeam &&
              ((t.memberIds || []).includes(u.key) ||
                (t.memberIds || []).includes(agent?.id || "") ||
                (t.adminIds || []).includes(u.key) ||
                (t.adminIds || []).includes(agent?.id || "")),
          );
        if (!inTeam) return false;
      }
      if (!q) return true;
      return (
        u.displayName.toLowerCase().includes(q) ||
        (u.userName || "").toLowerCase().includes(q) ||
        (u.personalCode || "").toLowerCase().includes(q) ||
        (u.email || "").toLowerCase().includes(q) ||
        role.includes(q) ||
        role === q
      );
    })
    .slice(0, peopleOnly ? 80 : 25)
    .map((u) => {
      const agent =
        agentByKey.get(u.key.toLowerCase()) ||
        agentByKey.get((u.userName || "").toLowerCase());
      return {
        type: "user" as const,
        id: u.key,
        label: u.displayName,
        role: u.assignedRole || agent?.role || undefined,
        departmentId: u.departmentId || agent?.departmentId,
        teamId: agent?.teamId,
        meta: u.assignedRole || u.userName,
      };
    });

  const teams = routing.teams
    .filter((t) => {
      if (filterDept && t.departmentId !== filterDept) return false;
      if (filterTeam && t.id !== filterTeam) return false;
      if (!q) return true;
      return t.name.toLowerCase().includes(q);
    })
    .slice(0, 25)
    .map((t) => ({
      type: "team" as const,
      id: t.id,
      label: t.name,
      meta:
        routing.departments.find((d) => d.id === t.departmentId)?.name ||
        undefined,
    }));

  const departments = routing.departments
    .filter((d) => {
      if (filterDept && d.id !== filterDept) return false;
      if (!q) return true;
      return d.name.toLowerCase().includes(q);
    })
    .slice(0, 25)
    .map((d) => ({
      type: "department" as const,
      id: d.id,
      label: d.name,
    }));

  const orgNodes = routing.departments
    .flatMap((d) =>
      (d.orgTree || []).map((n) => ({
        type: "org_node" as const,
        id: n.id,
        label: n.name,
        meta: `${d.name}${n.title ? ` · ${n.title}` : ""}`,
        departmentId: d.id,
        cascade: "subtree" as const,
      })),
    )
    .filter((n) => {
      if (!q) return true;
      return (
        n.label.toLowerCase().includes(q) ||
        (n.meta || "").toLowerCase().includes(q)
      );
    })
    .slice(0, 25);

  const roles = AGENT_ROLES.filter((r) => !q || r.includes(q) || r === q).map(
    (r) => ({
      type: "role" as const,
      id: r,
      label: r,
    }),
  );

  return withCors(
    NextResponse.json({
      ok: true,
      results: peopleOnly
        ? users
        : [...users, ...teams, ...departments, ...orgNodes, ...roles],
      departments: routing.departments.map((d) => ({
        id: d.id,
        name: d.name,
        orgTree: d.orgTree || [],
      })),
      teams: routing.teams.map((t) => ({
        id: t.id,
        name: t.name,
        departmentId: t.departmentId,
      })),
      roles: AGENT_ROLES,
    }),
  );
}

export async function POST(req: Request) {
  const withCors = (res: NextResponse) => applyCors(req, res);
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.error;
  const user = auth.session?.user;
  if (!user && !auth.bypassed) {
    return withCors(NextResponse.json({ error: "NO_USER" }, { status: 401 }));
  }

  const body = (await req.json()) as {
    uploadId?: string;
    shares?: KnowledgeShareTarget[];
  };
  const uploadId = body.uploadId?.trim() || "";
  if (!uploadId) {
    return withCors(
      NextResponse.json({ error: "uploadId required" }, { status: 400 }),
    );
  }

  const item = await getUploadById(uploadId);
  if (!item) {
    return withCors(
      NextResponse.json({ error: "UPLOAD_NOT_FOUND" }, { status: 404 }),
    );
  }

  const routing = await getRoutingStore();
  const op = buildOperatorContext(auth, routing.agents);
  const key = user ? ssoAclKey(user) : op.agent?.id || "bypass";
  const teamAdminOf = new Set(
    routing.teams
      .filter((t) => (t.adminIds || []).includes(key))
      .map((t) => t.id),
  );
  const isAdmin = Boolean(op.bypassed || op.agent?.role === "admin");

  if (
    !canShareUpload(item.ownerId || item.createdBy, key, teamAdminOf, isAdmin)
  ) {
    // Also allow if current user is team admin of a team that already has access
    // or owns the file via agent id match
    const agent = user ? findAgentForUser(user, routing.agents) : op.agent;
    const owns =
      agent &&
      (item.ownerId === agent.id ||
        (item.createdBy || "").toLowerCase() ===
          (agent.name || "").toLowerCase());
    if (!owns && !isAdmin) {
      return withCors(
        NextResponse.json({ error: "FORBIDDEN_SHARE" }, { status: 403 }),
      );
    }
  }

  const shares = Array.isArray(body.shares) ? body.shares : [];
  const cleaned: KnowledgeShareTarget[] = shares
    .filter(
      (s) =>
        s &&
        ["user", "team", "role", "department", "org_node", "all"].includes(
          s.type,
        ) &&
        String(s.id || "").trim(),
    )
    .map((s) => ({
      type: s.type,
      id: s.type === "all" ? "*" : String(s.id).trim(),
      label:
        s.type === "all"
          ? s.label || "همه کاربران"
          : s.label,
      departmentId:
        typeof s.departmentId === "string" && s.departmentId.trim()
          ? s.departmentId.trim()
          : undefined,
      cascade:
        s.type === "org_node"
          ? s.cascade === "node" || s.cascade === "ancestors"
            ? s.cascade
            : "subtree"
          : undefined,
      sharedAt: s.sharedAt,
      sharedBy: s.sharedBy,
    }));

  const updated = await setUploadShares(uploadId, cleaned, {
    by: key,
    ownerId: item.ownerId || key,
  });

  await writeAudit({
    action: "knowledge.share",
    actorId: user?.id,
    actorName: user?.displayName,
    resourceType: "knowledge_doc",
    resourceId: uploadId,
    outcome: "ok",
    meta: { shareCount: cleaned.length },
  }).catch(() => undefined);

  return withCors(NextResponse.json({ ok: true, item: updated }));
}
