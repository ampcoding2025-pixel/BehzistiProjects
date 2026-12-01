import { NextResponse } from "next/server";
import {
  appendMessage,
  getSession,
  listSessions,
  setSessionStatus,
} from "@/lib/store";
import {
  filterQueueForAgent,
  getDistributionMode,
  getRoutingStore,
  pickAutomaticAgent,
  resolveOrgLabels,
} from "@/lib/routing";

export const runtime = "nodejs";

function withCors(res: NextResponse) {
  res.headers.set("Access-Control-Allow-Origin", "*");
  res.headers.set("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.headers.set("Access-Control-Allow-Headers", "Content-Type, X-App-Id, Authorization");
  return res;
}

export async function OPTIONS() {
  return withCors(new NextResponse(null, { status: 204 }));
}

/** User requests live agent, or agent claims / assigns / replies. */
export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      action: "request" | "claim" | "assign" | "reply" | "close";
      sessionId: string;
      agentId?: string;
      agentName?: string;
      message?: string;
      departmentId?: string;
      teamId?: string;
    };

    if (!body.sessionId || !body.action) {
      return withCors(NextResponse.json({ error: "پارامتر ناقص است" }, { status: 400 }));
    }

    const session = await getSession(body.sessionId);
    if (!session) {
      return withCors(NextResponse.json({ error: "جلسه پیدا نشد" }, { status: 404 }));
    }

    if (body.action === "request") {
      const routing = await getRoutingStore();
      const mode = routing.settings.distributionMode;
      const departmentId = body.departmentId || session.departmentId;
      const teamId = body.teamId || session.teamId;
      const labels = resolveOrgLabels(routing, departmentId, teamId);

      if (mode === "least_loaded") {
        const picked = await pickAutomaticAgent({ departmentId, teamId });
        if (picked) {
          await setSessionStatus(body.sessionId, "with_agent", {
            agentId: picked.agent.id,
            agentName: picked.agent.name,
            departmentId: picked.agent.departmentId,
            departmentName: picked.departmentName,
            teamId: picked.agent.teamId,
            teamName: picked.teamName,
            assignedBy: "automatic",
          });
          await appendMessage(body.sessionId, {
            role: "system",
            content: `گفتگو به‌صورت خودکار به ${picked.agent.name} (${picked.teamName || picked.departmentName || "تیم پشتیبانی"}) ارجاع شد.`,
          });
          return withCors(NextResponse.json(await getSession(body.sessionId)));
        }
      }

      await setSessionStatus(body.sessionId, "waiting_agent", {
        departmentId,
        departmentName: labels.departmentName,
        teamId,
        teamName: labels.teamName,
        agentId: undefined,
        agentName: undefined,
        assignedBy: undefined,
      });
      const queueHint =
        labels.teamName || labels.departmentName
          ? ` در صف ${[labels.departmentName, labels.teamName].filter(Boolean).join(" / ")}`
          : "";
      const waitingMessage =
        mode === "least_loaded"
          ? `درخواست اتصال ثبت شد${queueHint}. در حال حاضر کارشناس آنلاینی برای تخصیص خودکار در دسترس نیست؛ به‌محض آزاد شدن کارشناس وصل می‌شوید.`
          : mode === "manual_only"
            ? `درخواست اتصال ثبت شد${queueHint}. یک مدیر گفتگو را به‌صورت دستی به اپراتور اختصاص می‌دهد.`
            : `درخواست اتصال به کارشناس زنده ثبت شد${queueHint}. کارشناس گفتگو را از صف مشترک می‌پذیرد.`;
      await appendMessage(body.sessionId, {
        role: "assistant",
        content: waitingMessage,
      });
      return withCors(NextResponse.json(await getSession(body.sessionId)));
    }

    if (body.action === "claim") {
      const routing = await getRoutingStore();
      const agent =
        (body.agentId && routing.agents.find((a) => a.id === body.agentId)) || null;
      const name = agent?.name || body.agentName?.trim() || "کارشناس بهزیستی";
      const agentId = agent?.id || body.agentId || "agent-1";
      const departmentId = agent?.departmentId || session.departmentId;
      const teamId = agent?.teamId || session.teamId;
      const labels = resolveOrgLabels(routing, departmentId, teamId);

      await setSessionStatus(body.sessionId, "with_agent", {
        agentId,
        agentName: name,
        departmentId,
        departmentName: labels.departmentName,
        teamId,
        teamName: labels.teamName,
        assignedBy: "claim",
      });
      await appendMessage(body.sessionId, {
        role: "system",
        content: `${name} گفتگو را پذیرفت${labels.teamName ? ` · ${labels.teamName}` : ""}.`,
      });
      return withCors(NextResponse.json(await getSession(body.sessionId)));
    }

    if (body.action === "assign") {
      const routing = await getRoutingStore();
      const agent = routing.agents.find((a) => a.id === body.agentId);
      if (!agent) {
        return withCors(NextResponse.json({ error: "کارشناس پیدا نشد" }, { status: 404 }));
      }
      const labels = resolveOrgLabels(routing, agent.departmentId, agent.teamId);
      await setSessionStatus(body.sessionId, "with_agent", {
        agentId: agent.id,
        agentName: agent.name,
        departmentId: agent.departmentId,
        departmentName: labels.departmentName,
        teamId: agent.teamId,
        teamName: labels.teamName,
        assignedBy: "manual",
      });
      await appendMessage(body.sessionId, {
        role: "system",
        content: `گفتگو به‌صورت دستی به ${agent.name} (${labels.teamName || labels.departmentName || "پشتیبانی"}) ارجاع شد.`,
      });
      return withCors(NextResponse.json(await getSession(body.sessionId)));
    }

    if (body.action === "reply") {
      const text = (body.message ?? "").trim();
      if (!text) {
        return withCors(NextResponse.json({ error: "پیام خالی است" }, { status: 400 }));
      }
      if (session.status !== "with_agent") {
        return withCors(
          NextResponse.json(
            { error: "ابتدا جلسه را به کارشناس اختصاص دهید" },
            { status: 400 },
          ),
        );
      }
      await appendMessage(body.sessionId, {
        role: "agent",
        content: text,
      });
      return withCors(NextResponse.json(await getSession(body.sessionId)));
    }

    if (body.action === "close") {
      await setSessionStatus(body.sessionId, "closed");
      await appendMessage(body.sessionId, {
        role: "system",
        content: "گفتگو توسط کارشناس بسته شد. در صورت نیاز می‌توانید سؤال جدیدی بپرسید.",
      });
      return withCors(NextResponse.json(await getSession(body.sessionId)));
    }

    return withCors(NextResponse.json({ error: "action نامعتبر" }, { status: 400 }));
  } catch (err) {
    console.error(err);
    return withCors(NextResponse.json({ error: "خطای داخلی سرور" }, { status: 500 }));
  }
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const agentId = searchParams.get("agentId");
  const departmentId = searchParams.get("departmentId");
  const teamId = searchParams.get("teamId");

  const [sessions, routing, mode] = await Promise.all([
    listSessions(),
    getRoutingStore(),
    getDistributionMode(),
  ]);

  const agent = agentId ? routing.agents.find((a) => a.id === agentId) || null : null;
  let queue = filterQueueForAgent(sessions, agent, mode);

  if (departmentId) {
    queue = queue.filter((s) => !s.departmentId || s.departmentId === departmentId);
  }
  if (teamId) {
    queue = queue.filter((s) => !s.teamId || s.teamId === teamId);
  }

  return withCors(
    NextResponse.json({
      sessions: queue,
      all: sessions,
      distributionMode: mode,
      departments: routing.departments,
      teams: routing.teams,
      agents: routing.agents,
    }),
  );
}
