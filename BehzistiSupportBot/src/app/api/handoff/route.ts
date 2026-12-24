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
import { corsPreflight, withCors as applyCors } from "@/lib/http/cors";
import { requireAuth } from "@/lib/http/authz";
import {
  buildOperatorContext,
  canActOnSession,
  hasPermission,
  isWithinBusinessHours,
} from "@/lib/operator-authz";
import { writeAudit } from "@/lib/audit/log";

export const runtime = "nodejs";

/** User requests live agent, or agent claims / assigns / replies. */
export async function OPTIONS(req: Request) {
  return corsPreflight(req);
}

export async function POST(req: Request) {
  const withCors = (res: NextResponse) => applyCors(req, res);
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

    // Operator actions require SSO (mock or real). End-user "request" stays public.
    let actorId: string | undefined;
    let actorName: string | undefined;
    let op = buildOperatorContext({ session: null, bypassed: false }, []);

    if (body.action !== "request") {
      const auth = await requireAuth(req);
      if (!auth.ok) return auth.error;
      const routingForAuth = await getRoutingStore();
      op = buildOperatorContext(auth, routingForAuth.agents);
      actorId = auth.session?.user.id || op.agent?.id;
      actorName = auth.session?.user.displayName || op.agent?.name;

      if (!op.bypassed && !op.agent) {
        await writeAudit({
          action: `handoff.${body.action}`,
          actorId,
          actorName,
          resourceType: "chat_session",
          resourceId: body.sessionId,
          outcome: "denied",
          meta: { reason: "operator_not_linked" },
        }).catch(() => undefined);
        return withCors(
          NextResponse.json(
            {
              error:
                "حساب شما به کارشناس پشتیبانی متصل نیست. ایمیل SSO را در پروفایل کارشناس ثبت کنید.",
            },
            { status: 403 },
          ),
        );
      }
    }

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

    const routing = await getRoutingStore();
    const withinHours = isWithinBusinessHours(routing.settings.businessHours);
    const afterHoursOverride = hasPermission(op, "manageSettings");

    if (body.action === "claim") {
      if (!hasPermission(op, "claimConversation")) {
        return withCors(
          NextResponse.json({ error: "مجوز پذیرش گفتگو ندارید" }, { status: 403 }),
        );
      }
      if (!withinHours && !afterHoursOverride) {
        return withCors(
          NextResponse.json(
            { error: "خارج از ساعات پاسخگویی؛ پذیرش گفتگو مجاز نیست" },
            { status: 403 },
          ),
        );
      }

      // Bind claim to authenticated operator — ignore spoofed agentId from client
      const agent =
        op.agent ||
        (op.bypassed && body.agentId
          ? routing.agents.find((a) => a.id === body.agentId) || null
          : null);
      if (!agent) {
        return withCors(
          NextResponse.json({ error: "کارشناس احرازشده پیدا نشد" }, { status: 403 }),
        );
      }

      if (session.status === "with_agent" && session.agentId && session.agentId !== agent.id) {
        if (!hasPermission(op, "assignConversation")) {
          return withCors(
            NextResponse.json({ error: "این گفتگو قبلاً به کارشناس دیگری اختصاص یافته است" }, { status: 409 }),
          );
        }
      }

      const departmentId = agent.departmentId || session.departmentId;
      const teamId = agent.teamId || session.teamId;
      const labels = resolveOrgLabels(routing, departmentId, teamId);

      await setSessionStatus(body.sessionId, "with_agent", {
        agentId: agent.id,
        agentName: agent.name,
        departmentId,
        departmentName: labels.departmentName,
        teamId,
        teamName: labels.teamName,
        assignedBy: "claim",
      });
      await appendMessage(body.sessionId, {
        role: "system",
        content: `${agent.name} گفتگو را پذیرفت${labels.teamName ? ` · ${labels.teamName}` : ""}.`,
      });
      await writeAudit({
        action: "handoff.claim",
        actorId,
        actorName: actorName || agent.name,
        resourceType: "chat_session",
        resourceId: body.sessionId,
        outcome: "ok",
        meta: { agentId: agent.id },
      }).catch(() => undefined);
      return withCors(NextResponse.json(await getSession(body.sessionId)));
    }

    if (body.action === "assign") {
      if (!hasPermission(op, "assignConversation")) {
        return withCors(
          NextResponse.json({ error: "مجوز ارجاع گفتگو ندارید" }, { status: 403 }),
        );
      }
      if (!withinHours && !afterHoursOverride) {
        return withCors(
          NextResponse.json(
            { error: "خارج از ساعات پاسخگویی؛ ارجاع گفتگو مجاز نیست" },
            { status: 403 },
          ),
        );
      }
      const agent = routing.agents.find((a) => a.id === body.agentId && !a.deleted);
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
      await writeAudit({
        action: "handoff.assign",
        actorId,
        actorName,
        resourceType: "chat_session",
        resourceId: body.sessionId,
        outcome: "ok",
        meta: { assigneeId: agent.id },
      }).catch(() => undefined);
      return withCors(NextResponse.json(await getSession(body.sessionId)));
    }

    if (body.action === "reply") {
      if (!hasPermission(op, "replyConversation")) {
        return withCors(
          NextResponse.json({ error: "مجوز پاسخ به گفتگو ندارید" }, { status: 403 }),
        );
      }
      if (!canActOnSession(op, session)) {
        return withCors(
          NextResponse.json(
            { error: "فقط کارشناس مسئول یا سرپرست می‌تواند پاسخ دهد" },
            { status: 403 },
          ),
        );
      }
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
      await writeAudit({
        action: "handoff.reply",
        actorId,
        actorName,
        resourceType: "chat_session",
        resourceId: body.sessionId,
        outcome: "ok",
      }).catch(() => undefined);
      return withCors(NextResponse.json(await getSession(body.sessionId)));
    }

    if (body.action === "close") {
      if (!hasPermission(op, "closeConversation")) {
        return withCors(
          NextResponse.json({ error: "مجوز بستن گفتگو ندارید" }, { status: 403 }),
        );
      }
      if (!canActOnSession(op, session)) {
        return withCors(
          NextResponse.json(
            { error: "فقط کارشناس مسئول یا سرپرست می‌تواند گفتگو را ببندد" },
            { status: 403 },
          ),
        );
      }
      await setSessionStatus(body.sessionId, "closed");
      await appendMessage(body.sessionId, {
        role: "system",
        content: "گفتگو توسط کارشناس بسته شد. در صورت نیاز می‌توانید سؤال جدیدی بپرسید.",
      });
      await writeAudit({
        action: "handoff.close",
        actorId,
        actorName,
        resourceType: "chat_session",
        resourceId: body.sessionId,
        outcome: "ok",
      }).catch(() => undefined);
      return withCors(NextResponse.json(await getSession(body.sessionId)));
    }

    return withCors(NextResponse.json({ error: "action نامعتبر" }, { status: 400 }));
  } catch (err) {
    console.error(err);
    return withCors(NextResponse.json({ error: "خطای داخلی سرور" }, { status: 500 }));
  }
}

export async function GET(req: Request) {
  const withCors = (res: NextResponse) => applyCors(req, res);
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.error;

  const routing = await getRoutingStore();
  const op = buildOperatorContext(auth, routing.agents);

  if (!op.bypassed && !op.agent) {
    return withCors(
      NextResponse.json(
        { error: "حساب شما به کارشناس پشتیبانی متصل نیست" },
        { status: 403 },
      ),
    );
  }
  if (!hasPermission(op, "viewQueue")) {
    return withCors(
      NextResponse.json({ error: "مجوز مشاهده صف ندارید" }, { status: 403 }),
    );
  }

  const { searchParams } = new URL(req.url);
  const departmentId = searchParams.get("departmentId");
  const teamId = searchParams.get("teamId");

  const [sessions, mode] = await Promise.all([listSessions(), getDistributionMode()]);

  // Always scope to authenticated operator — client agentId query is ignored
  const agent = op.agent;
  let queue = filterQueueForAgent(sessions, agent, mode);

  if (departmentId) {
    queue = queue.filter((s) => !s.departmentId || s.departmentId === departmentId);
  }
  if (teamId) {
    queue = queue.filter((s) => !s.teamId || s.teamId === teamId);
  }

  const canSeeAll =
    op.bypassed ||
    op.agent?.role === "admin" ||
    hasPermission(op, "manageDepartment") ||
    hasPermission(op, "manageSettings");

  return withCors(
    NextResponse.json({
      sessions: queue,
      all: canSeeAll ? sessions : queue,
      distributionMode: mode,
      departments: routing.departments,
      teams: routing.teams,
      agents: canSeeAll
        ? routing.agents
        : routing.agents.filter(
            (a) =>
              !a.deleted &&
              (a.id === agent?.id ||
                a.departmentId === agent?.departmentId ||
                a.teamId === agent?.teamId),
          ),
      operator: agent
        ? { id: agent.id, name: agent.name, role: agent.role, access: agent.access }
        : null,
    }),
  );
}
