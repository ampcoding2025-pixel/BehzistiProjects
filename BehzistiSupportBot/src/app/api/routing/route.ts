import { NextResponse } from "next/server";
import {
  getRoutingStore,
  normalizeDistributionMode,
  normalizeMaxOpenChats,
  setAgentDeleted,
  setAgentOnline,
  setBusinessHours,
  setDistributionMode,
  setMaxOpenChatsPerAgent,
  upsertAgent,
  upsertDepartment,
  upsertTeam,
} from "@/lib/routing";
import { listSessions } from "@/lib/store";
import type { BusinessHours, DistributionMode } from "@/lib/types";

const DISTRIBUTION_MODES: DistributionMode[] = [
  "shared_queue",
  "least_loaded",
  "manual_only",
];

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function withCors(res: NextResponse) {
  res.headers.set("Access-Control-Allow-Origin", "*");
  res.headers.set("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.headers.set("Access-Control-Allow-Headers", "Content-Type, X-App-Id, Authorization");
  return res;
}

export async function OPTIONS() {
  return withCors(new NextResponse(null, { status: 204 }));
}

export async function GET() {
  try {
    const [routing, sessions] = await Promise.all([getRoutingStore(), listSessions()]);
    const loadByAgent: Record<string, number> = {};
    for (const s of sessions) {
      if (s.status === "with_agent" && s.agentId) {
        loadByAgent[s.agentId] = (loadByAgent[s.agentId] || 0) + 1;
      }
    }
    return withCors(
      NextResponse.json(
        { ...routing, loadByAgent },
        { headers: { "Cache-Control": "no-store" } },
      ),
    );
  } catch (error) {
    console.error("[routing GET]", error);
    return withCors(
      NextResponse.json({ error: "Could not load routing settings." }, { status: 500 }),
    );
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      action:
        | "setMode"
        | "setMaxOpenChats"
        | "setBusinessHours"
        | "upsertDepartment"
        | "upsertTeam"
        | "upsertAgent"
        | "setAgentOnline"
        | "setAgentDeleted";
      distributionMode?: DistributionMode | "manual" | "automatic";
      maxOpenChatsPerAgent?: number;
      businessHours?: BusinessHours;
      department?: {
        id?: string;
        name: string;
        description?: string;
        aiEnabled?: boolean;
        memberIds?: string[];
      };
      team?: { id?: string; name: string; departmentId: string; description?: string };
      agent?: {
        id?: string;
        name: string;
        departmentId: string;
        teamId: string;
        email?: string;
        online?: boolean;
        deleted?: boolean;
        role?: "admin" | "supervisor" | "agent" | "viewer";
        access?: Partial<{
          viewQueue: boolean;
          claimConversation: boolean;
          assignConversation: boolean;
          replyConversation: boolean;
          closeConversation: boolean;
          manageTeam: boolean;
          manageDepartment: boolean;
          manageSettings: boolean;
        }>;
      };
      agentId?: string;
      online?: boolean;
      deleted?: boolean;
    };

    if (body.action === "setMode") {
      const mode = normalizeDistributionMode(body.distributionMode);
      if (
        !body.distributionMode ||
        (!DISTRIBUTION_MODES.includes(body.distributionMode as DistributionMode) &&
          body.distributionMode !== "manual" &&
          body.distributionMode !== "automatic")
      ) {
        return withCors(NextResponse.json({ error: "حالت توزیع نامعتبر است" }, { status: 400 }));
      }
      const store = await setDistributionMode(mode);
      return withCors(NextResponse.json(store));
    }

    if (body.action === "setMaxOpenChats") {
      if (typeof body.maxOpenChatsPerAgent !== "number") {
        return withCors(
          NextResponse.json({ error: "تعداد گفتگو نامعتبر است" }, { status: 400 }),
        );
      }
      const store = await setMaxOpenChatsPerAgent(
        normalizeMaxOpenChats(body.maxOpenChatsPerAgent),
      );
      return withCors(NextResponse.json(store));
    }

    if (body.action === "setBusinessHours") {
      if (!body.businessHours) {
        return withCors(NextResponse.json({ error: "ساعت پاسخگویی لازم است" }, { status: 400 }));
      }
      const store = await setBusinessHours(body.businessHours);
      return withCors(NextResponse.json(store));
    }

    if (body.action === "upsertDepartment") {
      if (!body.department?.name?.trim()) {
        return withCors(NextResponse.json({ error: "نام اداره لازم است" }, { status: 400 }));
      }
      const store = await upsertDepartment(body.department);
      return withCors(NextResponse.json(store));
    }

    if (body.action === "upsertTeam") {
      if (!body.team?.name?.trim() || !body.team.departmentId) {
        return withCors(NextResponse.json({ error: "نام تیم و اداره لازم است" }, { status: 400 }));
      }
      const store = await upsertTeam(body.team);
      return withCors(NextResponse.json(store));
    }

    if (body.action === "upsertAgent") {
      if (!body.agent?.name?.trim() || !body.agent.departmentId || !body.agent.teamId) {
        return withCors(
          NextResponse.json({ error: "نام کارشناس، اداره و تیم لازم است" }, { status: 400 }),
        );
      }
      const store = await upsertAgent(body.agent);
      return withCors(NextResponse.json(store));
    }

    if (body.action === "setAgentOnline") {
      if (!body.agentId || typeof body.online !== "boolean") {
        return withCors(NextResponse.json({ error: "پارامتر ناقص است" }, { status: 400 }));
      }
      const store = await setAgentOnline(body.agentId, body.online);
      return withCors(NextResponse.json(store));
    }

    if (body.action === "setAgentDeleted") {
      if (!body.agentId || typeof body.deleted !== "boolean") {
        return withCors(NextResponse.json({ error: "پارامتر ناقص است" }, { status: 400 }));
      }
      const store = await setAgentDeleted(body.agentId, body.deleted);
      return withCors(NextResponse.json(store));
    }

    return withCors(NextResponse.json({ error: "action نامعتبر" }, { status: 400 }));
  } catch (error) {
    console.error("[routing POST]", error);
    const message = error instanceof Error ? error.message : "خطای داخلی سرور";
    const status =
      message === "DEPARTMENT_NOT_FOUND" ||
      message === "TEAM_NOT_FOUND" ||
      message === "AGENT_NOT_FOUND"
        ? 404
        : 500;
    return withCors(NextResponse.json({ error: message }, { status }));
  }
}
