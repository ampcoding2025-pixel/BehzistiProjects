import { NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { invalidateKnowledgeCache } from "@/lib/knowledge";
import {
  buildAnswer,
  isEchoOfQuestion,
  getRagTopK,
  retrieve,
  wantsHuman,
} from "@/lib/rag";
import { generateWithOllama, getOllamaConfig } from "@/lib/ollama";
import {
  generateWithOpenAiCompatible,
  getOpenAiCompatibleConfig,
} from "@/lib/openai-compatible";
import { answerFromUploadTableFacts } from "@/lib/table-facts";
import {
  generateWithCopilot,
  getAiProvider,
  getAiProviderStatuses,
  getCopilotStatus,
} from "@/lib/ai-provider";
import {
  appendMessage,
  createSession,
  getSession,
  patchSession,
  setSessionStatus,
} from "@/lib/store";
import type { ChatApiResponse } from "@/lib/types";
import { TraceBuilder, saveAgentTrace } from "@/lib/agent-trace";
import { corsPreflight, withCors as applyCors } from "@/lib/http/cors";
import { getOptionalAuth } from "@/lib/http/authz";
import {
  canAccessChatSession,
  isChatOperator,
  sessionForClient,
} from "@/lib/chat-access";
import { resolveCategoryIds } from "@/lib/category-acl";
import { applyClaimGate, verifyClaimsAgainstEvidence } from "@/lib/claim-verify";
import { executeTool } from "@/lib/tools/gateway";
import { enforceUploadAclForRag } from "@/lib/knowledge-uploads";
import { resolveUploadVisibility } from "@/lib/upload-visibility";
import { LOCALE_STORAGE_KEY } from "@/lib/i18n/messages";
import { matchWorkflow } from "@/lib/workflows";
import {
  applyCustomSkills,
  applyRecommendSkill,
  applyTicketsSkill,
  loadChatSkills,
} from "@/lib/skills/runtime";
import {
  detectRequestStatusIntent,
  extractCookieId,
} from "@/lib/intent/request-status";
import {
  fetchDidbanCookieWorkflow,
  formatRequestProgressAnswer,
} from "@/lib/didban/cookie-workflow";
import { detectArmaghanCaseIntent } from "@/lib/intent/armaghan-case";
import {
  armaghanCaseContextBlock,
  fetchArmaghanCaseById,
  fetchSampleArmaghanCase,
  formatArmaghanCaseAnswer,
  isArmaghanSourceEnabled,
  type ArmaghanCaseSummary,
} from "@/lib/armaghan/cases";
import {
  buildArmaghanPersonStory,
  formatArmaghanPersonStory,
} from "@/lib/armaghan/person-story";
import { defaultGovernance } from "@/lib/knowledge-lifecycle";
import type { RetrievedChunk } from "@/lib/types";
import { getRoutingStore } from "@/lib/routing";
import { buildOperatorContext } from "@/lib/operator-authz";

export const runtime = "nodejs";

function resolveRequestLocale(
  req: Request,
  bodyLocale?: string,
): "fa" | "en" {
  const fromBody = (bodyLocale || "").trim().toLowerCase();
  if (fromBody === "en" || fromBody === "fa") return fromBody;
  const cookie = req.headers.get("cookie") || "";
  const m = cookie.match(
    new RegExp(
      `(?:^|;\\s*)${LOCALE_STORAGE_KEY.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}=(fa|en)`,
    ),
  );
  if (m?.[1] === "en" || m?.[1] === "fa") return m[1];
  return "fa";
}

function trimChunksForLlm(
  chunks: RetrievedChunk[],
  query: string,
): RetrievedChunk[] {
  const budget = /مجموع|جمع|اعتبار|مبلغ|بودجه|جدول/.test(query);
  const maxChunks = budget ? 8 : 5;
  const maxChars = budget ? 12000 : 7000;
  const out: RetrievedChunk[] = [];
  let used = 0;
  for (const chunk of chunks) {
    const size = (chunk.chunkText || chunk.doc.text || "").length;
    if (out.length >= maxChunks) break;
    if (out.length && used + size > maxChars) break;
    out.push(chunk);
    used += size;
  }
  return out.length ? out : chunks.slice(0, 3);
}

export async function OPTIONS(req: Request) {
  return corsPreflight(req);
}

export async function POST(req: Request) {
  const withCors = (res: NextResponse) => applyCors(req, res);
  void import("@/lib/ingest/ocr-job")
    .then((m) => m.resumeQueuedOcrJobsSoon())
    .catch(() => undefined);
  const trace = new TraceBuilder();
  try {
    const body = (await req.json()) as {
      sessionId?: string;
      accessKey?: string;
      message?: string;
      userLabel?: string;
      appId?: string;
      locale?: string;
      /** From inline collect form (not chat turns) */
      visitor?: { name?: string; contact?: string };
      /** Composer model dropdown: "auto" or a concrete model id */
      model?: string;
    };
    const requestedModel = (body.model || "").trim();

    const appId =
      body.appId?.trim() ||
      req.headers.get("x-app-id")?.trim() ||
      "default";

    const text = (body.message ?? "").trim();
    trace.beginStep();
    if (!text) {
      trace.addStep({
        id: "intake",
        label: "Receive message",
        labelFa: "دریافت پیام",
        status: "error",
        detail: "Empty message",
      });
      return withCors(NextResponse.json({ error: "پیام خالی است." }, { status: 400 }));
    }

    let session = body.sessionId ? await getSession(body.sessionId) : null;
    if (session) {
      const allowed = await canAccessChatSession(req, session, body);
      if (!allowed) {
        return withCors(
          NextResponse.json(
            { error: "دسترسی به این گفتگو مجاز نیست (کلید جلسه یا نقش کارشناس لازم است)" },
            { status: 403 },
          ),
        );
      }
    }
    trace.addStep({
      id: "intake",
      label: "Receive message",
      labelFa: "دریافت پیام",
      status: "ok",
      detail: session ? `Existing session ${session.id.slice(0, 8)}…` : "New session will be created",
      meta: { appId, hasSession: Boolean(session) },
    });

    if (session?.status === "with_agent" || session?.status === "waiting_agent") {
      await appendMessage(session.id, { role: "user", content: text });
      const updated = await getSession(session.id);
      trace.beginStep();
      trace.addStep({
        id: "human-intent",
        label: "Live agent channel",
        labelFa: "کانال کارشناس زنده",
        status: "skip",
        detail: `Session already ${updated!.status} — bot pipeline skipped`,
      });
      const liveTrace = trace.build({
        sessionId: session.id,
        appId,
        question: text,
        provider: "live-agent",
        handoffSuggested: false,
        status: updated!.status,
      });
      await saveAgentTrace(liveTrace).catch(() => undefined);
      return withCors(
        NextResponse.json({
          sessionId: session.id,
          accessKey: session.accessKey,
          message: updated!.messages[updated!.messages.length - 1],
          status: updated!.status,
          handoffSuggested: false,
          note:
            updated!.status === "waiting_agent"
              ? "در صف کارشناس هستید."
              : "پیام برای کارشناس ارسال شد.",
          trace: liveTrace,
        }),
      );
    }

    const chatSkills = await loadChatSkills();
    const transferEnabled = !!chatSkills.enabled.transfer;
    const workflowEnabled = !!chatSkills.enabled.workflow;
    const collectEnabled = !!chatSkills.enabled.collect;
    const ticketsEnabled = !!chatSkills.enabled.tickets;
    const recommendEnabled = !!chatSkills.enabled.recommend;
    const armaghanStoryEnabled = !!chatSkills.enabled["armaghan-story"];

    trace.beginStep();
    if (transferEnabled && wantsHuman(text)) {
      if (!session) {
        session = await createSession(body.userLabel, appId);
      }
      await appendMessage(session.id, { role: "user", content: text });
      await setSessionStatus(session.id, "waiting_agent");
      const msg = await appendMessage(session.id, {
        role: "assistant",
        content:
          "درخواست شما ثبت شد. در حال اتصال به کارشناس زنده سازمان بهزیستی هستم. لطفاً منتظر بمانید.",
        confidence: 0,
      });
      trace.addStep({
        id: "human-intent",
        label: "Human handoff intent",
        labelFa: "تشخیص درخواست کارشناس",
        status: "ok",
        detail: "Explicit live-agent request detected — queued",
        meta: { skill: "transfer" },
      });
      const response: ChatApiResponse & { trace: unknown } = {
        sessionId: session.id,
        accessKey: session.accessKey,
        message: msg.messages[msg.messages.length - 1],
        status: "waiting_agent",
        handoffSuggested: true,
        trace: null,
      };
      const humanTrace = trace.build({
        sessionId: session.id,
        appId,
        question: text,
        provider: "handoff",
        confidence: 0,
        handoffSuggested: true,
        status: "waiting_agent",
      });
      await saveAgentTrace(humanTrace).catch(() => undefined);
      response.trace = humanTrace;
      return withCors(NextResponse.json(response));
    }
    trace.addStep({
      id: "human-intent",
      label: "Human handoff intent",
      labelFa: "تشخیص درخواست کارشناس",
      status: "ok",
      detail: transferEnabled
        ? "No explicit live-agent request"
        : "Transfer skill disabled — handoff skipped",
      meta: { transferEnabled },
    });

    const selectedProvider = await getAiProvider();
    trace.beginStep();
    if (selectedProvider === "copilot") {
      const status = await getCopilotStatus();
      if (!status.connected) {
        trace.addStep({
          id: "provider-gate",
          label: "AI provider gate",
          labelFa: "بررسی ارائه‌دهنده هوش مصنوعی",
          status: "error",
          detail: status.error ?? "Copilot not connected",
          meta: { provider: "copilot" },
        });
        return withCors(
          NextResponse.json(
            {
              error:
                status.error ??
                "GitHub Copilot is not connected. Check Settings → AI provider.",
            },
            { status: 503 },
          ),
        );
      }
      trace.addStep({
        id: "provider-gate",
        label: "AI provider gate",
        labelFa: "بررسی ارائه‌دهنده هوش مصنوعی",
        status: "ok",
        detail: "Copilot connected",
        meta: { provider: "copilot" },
      });
    } else if (selectedProvider === "openai") {
      const statuses = await getAiProviderStatuses();
      if (!statuses.openai.connected) {
        trace.addStep({
          id: "provider-gate",
          label: "AI provider gate",
          labelFa: "بررسی ارائه‌دهنده هوش مصنوعی",
          status: "error",
          detail: statuses.openai.error ?? "OpenAI-compatible not connected",
          meta: { provider: "openai" },
        });
        return withCors(
          NextResponse.json(
            {
              error:
                statuses.openai.error ??
                "OpenAI-compatible provider is not connected. Check Settings → AI provider.",
            },
            { status: 503 },
          ),
        );
      }
      trace.addStep({
        id: "provider-gate",
        label: "AI provider gate",
        labelFa: "بررسی ارائه‌دهنده هوش مصنوعی",
        status: "ok",
        detail: `OpenAI-compatible ready (${statuses.openai.model ?? "model"})`,
        meta: { provider: "openai" },
      });
    } else {
      const ollamaCfg = getOllamaConfig();
      trace.addStep({
        id: "provider-gate",
        label: "AI provider gate",
        labelFa: "بررسی ارائه‌دهنده هوش مصنوعی",
        status: ollamaCfg.enabled ? "ok" : "warn",
        detail: ollamaCfg.enabled
          ? `Ollama selected · model ${ollamaCfg.model}`
          : "Ollama selected but not fully configured — lexical fallback allowed",
        meta: { provider: "ollama", model: ollamaCfg.model },
      });
    }

    if (!session) {
      session = await createSession(body.userLabel, appId);
    }
    await appendMessage(session.id, { role: "user", content: text });
    session = (await getSession(session.id)) || session;
    // Non-null after createSession + reload (nested helpers need a stable binding).
    const chatSession = session;

    const scopeAppId = chatSession.appId || appId;
    const authSession = await getOptionalAuth(req);
    const routingForAcl = await getRoutingStore();
    const opForAcl = buildOperatorContext(
      { session: authSession ?? null, bypassed: false },
      routingForAcl.agents,
    );
    const isAdminOperator = Boolean(opForAcl.agent?.role === "admin");
    const categoryIds = await resolveCategoryIds({
      user: authSession?.user,
      appId: scopeAppId,
      unrestricted: isAdminOperator,
    });
    const uploadVisibility = await resolveUploadVisibility(authSession, {
      bypassed: isAdminOperator,
    });
    const locale = resolveRequestLocale(req, body.locale);

    // Collect skill: visitor comes from inline form (never eats the user's question)
    if (collectEnabled && body.visitor?.name) {
      const name = String(body.visitor.name).trim();
      const contact = String(body.visitor.contact || "").trim();
      if (name.length >= 2) {
        await patchSession(session.id, {
          userLabel: name,
          skillState: {
            ...(session.skillState || {}),
            collectStep: "done",
            visitorName: name,
            visitorContact: contact || undefined,
          },
        });
        session = (await getSession(session.id)) || session;
        trace.beginStep();
        trace.addStep({
          id: "skill-collect",
          label: "Collect client details",
          labelFa: "جمع‌آوری اطلاعات مراجع",
          status: "ok",
          detail: "Visitor form submitted",
          meta: { skill: "collect", hasContact: Boolean(contact) },
        });
      }
    }

    // Armaghan: sample / lookup / follow-up on a real read-only case
    // Reload skill state in case collect/patch updated the session earlier.
    const liveSession = (await getSession(chatSession.id)) || chatSession;
    let armaghanEnabled = false;
    try {
      armaghanEnabled = await isArmaghanSourceEnabled();
    } catch (e) {
      console.error("[armaghan] source enabled check failed", e);
    }
    const activeArmaghanId = liveSession.skillState?.lastArmaghanTxnId || null;
    const armaghanIntent = detectArmaghanCaseIntent(text, {
      hasActiveCase: Boolean(activeArmaghanId),
    });
    let awaitingArmaghan = Boolean(liveSession.skillState?.awaitingArmaghanTxnId);
    const armaghanIdFromText = armaghanIntent.txnId;

    if (
      awaitingArmaghan &&
      !armaghanIdFromText &&
      !armaghanIntent.wantsSample &&
      !armaghanIntent.wantsLookup &&
      text.trim().length > 48
    ) {
      awaitingArmaghan = false;
      await patchSession(chatSession.id, {
        skillState: {
          ...(chatSession.skillState || {}),
          awaitingArmaghanTxnId: false,
        },
      });
    }

    async function replyWithArmaghanCase(
      caseRow: ArmaghanCaseSummary,
      detail: string,
    ) {
      if (caseRow.id > 0 && caseRow.source === "armaghan") {
        await patchSession(chatSession.id, {
          skillState: {
            ...(chatSession.skillState || {}),
            awaitingArmaghanTxnId: false,
            lastArmaghanTxnId: caseRow.id,
            lastArmaghanCaseTitle: caseRow.title,
          },
        });
      }
      const contentFa = formatArmaghanCaseAnswer(caseRow, locale);
      const msg = await appendMessage(chatSession.id, {
        role: "assistant",
        content: contentFa,
        confidence: caseRow.source === "armaghan" ? 0.95 : 0.4,
      });
      trace.addStep({
        id: "intent-armaghan-case",
        label: "Armaghan case",
        labelFa: "پرونده ارمغان",
        status: caseRow.source === "armaghan" ? "ok" : "warn",
        detail,
        meta: {
          txnId: caseRow.id || null,
          source: caseRow.source,
          stage: caseRow.stage,
        },
      });
      const caseTrace = trace.build({
        sessionId: chatSession.id,
        appId: scopeAppId,
        question: text,
        provider: "armaghan-case",
        confidence: caseRow.source === "armaghan" ? 0.95 : 0.4,
        handoffSuggested: false,
        status: chatSession.status,
      });
      await saveAgentTrace(caseTrace).catch(() => undefined);
      return withCors(
        NextResponse.json({
          sessionId: chatSession.id,
          accessKey: chatSession.accessKey,
          message: msg.messages[msg.messages.length - 1],
          status: chatSession.status,
          handoffSuggested: false,
          skillsApplied: ["armaghan-case"],
          trace: caseTrace,
        }),
      );
    }

    if (
      armaghanEnabled &&
      armaghanStoryEnabled &&
      armaghanIntent.wantsPersonInvestigate
    ) {
      try {
        trace.beginStep();
        const story = await buildArmaghanPersonStory({
          nationalId: armaghanIntent.nationalId,
          random: !armaghanIntent.nationalId,
        });
        const person = story.person;
        if (person.personId > 0 && person.source === "armaghan") {
          await patchSession(chatSession.id, {
            skillState: {
              ...(chatSession.skillState || {}),
              lastArmaghanPersonId: person.personId,
              lastArmaghanNid: person.nid,
              lastArmaghanCaseTitle: [person.firstName, person.lastName]
                .filter(Boolean)
                .join(" "),
            },
          });
        }
        const content = formatArmaghanPersonStory(story, locale);
        const msg = await appendMessage(chatSession.id, {
          role: "assistant",
          content,
          confidence: story.source === "armaghan" ? 0.95 : 0.4,
        });
        trace.addStep({
          id: "skill-armaghan-story",
          label: "Armaghan person story",
          labelFa: "داستان پرونده ارمغان",
          status: story.source === "armaghan" ? "ok" : "warn",
          detail: person.nid
            ? `NID ${person.nid} · PersonId ${person.personId} · events ${story.events.length}`
            : person.note || "person unavailable",
          meta: {
            personId: person.personId || null,
            nid: person.nid || null,
            docCount: person.docCount,
            eventCount: story.events.length,
          },
        });
        const personTrace = trace.build({
          sessionId: chatSession.id,
          appId: scopeAppId,
          question: text,
          provider: "armaghan-story",
          confidence: story.source === "armaghan" ? 0.95 : 0.4,
          handoffSuggested: false,
          status: chatSession.status,
        });
        await saveAgentTrace(personTrace).catch(() => undefined);
        return withCors(
          NextResponse.json({
            sessionId: chatSession.id,
            accessKey: chatSession.accessKey,
            message: msg.messages[msg.messages.length - 1],
            status: chatSession.status,
            handoffSuggested: false,
            skillsApplied: ["armaghan-story"],
            trace: personTrace,
          }),
        );
      } catch (e) {
        console.error("[armaghan] person story failed", e);
        const msg = await appendMessage(chatSession.id, {
          role: "assistant",
          content:
            locale === "en"
              ? "Could not build an Armaghan person story right now."
              : "الان نتوانستم داستان پرونده ارمغان را بسازم. لطفاً دوباره تلاش کنید.",
          confidence: 0.3,
        });
        return withCors(
          NextResponse.json({
            sessionId: chatSession.id,
            accessKey: chatSession.accessKey,
            message: msg.messages[msg.messages.length - 1],
            status: chatSession.status,
            handoffSuggested: false,
            skillsApplied: ["armaghan-story"],
          }),
        );
      }
    }

    if (
      armaghanEnabled &&
      (armaghanIntent.wantsLookup || awaitingArmaghan) &&
      armaghanIdFromText
    ) {
      trace.beginStep();
      let found: ArmaghanCaseSummary | null = null;
      try {
        found = await fetchArmaghanCaseById(armaghanIdFromText);
      } catch (e) {
        console.error("[armaghan] lookup failed", e);
        found = null;
      }
      if (!found) {
        const ask =
          locale === "en"
            ? `No Armaghan transaction found with id ${armaghanIdFromText}. Send another id, or ask for a sample case.`
            : `تراکنش ارمغان با شماره ${armaghanIdFromText.toLocaleString("fa-IR")} پیدا نشد. شماره دیگری بفرستید یا بگویید «یک نمونه پرونده ارمغان».`;
        const msg = await appendMessage(chatSession.id, {
          role: "assistant",
          content: ask,
          confidence: 0.5,
        });
        return withCors(
          NextResponse.json({
            sessionId: chatSession.id,
            accessKey: chatSession.accessKey,
            message: msg.messages[msg.messages.length - 1],
            status: chatSession.status,
            handoffSuggested: false,
            skillsApplied: ["armaghan-case"],
          }),
        );
      }
      return replyWithArmaghanCase(
        found,
        `Armaghan txn ${armaghanIdFromText}`,
      );
    }

    if (armaghanEnabled && armaghanIntent.wantsSample) {
      try {
        trace.beginStep();
        const sample = await fetchSampleArmaghanCase({
          openOnly: armaghanIntent.wantsOpen,
          random: armaghanIntent.wantsRandom || armaghanIntent.wantsOpen,
        });
        return replyWithArmaghanCase(
          sample,
          sample.source === "armaghan"
            ? `${armaghanIntent.wantsOpen ? "Open " : ""}Armaghan txn ${sample.id}${armaghanIntent.wantsRandom ? " (random)" : ""}`
            : `Armaghan sample unavailable · ${sample.note || ""}`,
        );
      } catch (e) {
        console.error("[armaghan] sample failed", e);
        const msg = await appendMessage(chatSession.id, {
          role: "assistant",
          content:
            locale === "en"
              ? "Could not load an Armaghan case right now. Please try again."
              : "الان نتوانستم پرونده ارمغان را بخوانم. لطفاً دوباره تلاش کنید.",
          confidence: 0.3,
        });
        return withCors(
          NextResponse.json({
            sessionId: chatSession.id,
            accessKey: chatSession.accessKey,
            message: msg.messages[msg.messages.length - 1],
            status: chatSession.status,
            handoffSuggested: false,
            skillsApplied: ["armaghan-case"],
          }),
        );
      }
    }

    if (
      armaghanEnabled &&
      armaghanIntent.wantsLookup &&
      !armaghanIntent.txnId &&
      !armaghanIntent.wantsSample
    ) {
      await patchSession(chatSession.id, {
        skillState: {
          ...(chatSession.skillState || {}),
          awaitingArmaghanTxnId: true,
        },
      });
      const ask =
        locale === "en"
          ? "Send the Armaghan transaction id (MakeOverTransactions.Id), or ask for a sample real case."
          : "شماره تراکنش ارمغان را بفرستید، یا بگویید «یک نمونه پرونده واقعی ارمغان بده».";
      const msg = await appendMessage(chatSession.id, {
        role: "assistant",
        content: ask,
        confidence: 1,
      });
      return withCors(
        NextResponse.json({
          sessionId: chatSession.id,
          accessKey: chatSession.accessKey,
          message: msg.messages[msg.messages.length - 1],
          status: chatSession.status,
          handoffSuggested: false,
          skillsApplied: ["armaghan-case"],
        }),
      );
    }

    if (
      armaghanEnabled &&
      armaghanIntent.followUpAboutCase &&
      activeArmaghanId
    ) {
      try {
        trace.beginStep();
        const current = await fetchArmaghanCaseById(activeArmaghanId);
        if (current && current.source === "armaghan") {
          const qn = text
            .replace(/[ي]/g, "ی")
            .replace(/[ك]/g, "ک")
            .toLowerCase();
          const payed = Number(current.payedRows) || 0;
          const subsidy = Number(current.subsidySum) || 0;
          let direct: string | null = null;
          if (/(چند نفر|تعداد افراد|payed|beneficiar)/.test(qn)) {
            direct =
              locale === "en"
                ? `Case ${current.id} has ${payed} beneficiary row(s) in PayedMakeOvers.`
                : `پرونده ${current.id} شامل ${payed.toLocaleString("fa-IR")} ردیف فرد در PayedMakeOvers است.`;
          } else if (/(مرحله|وضعیت|stage|status)/.test(qn)) {
            direct =
              locale === "en"
                ? `Case ${current.id} is at stage: ${current.stageLabel}. List=${current.hasList ? "yes" : "no"}, bank=${current.hasBank ? "yes" : "no"}.`
                : `پرونده ${current.id} در مرحله «${current.stageLabel}» است. لیست افراد: ${current.hasList ? "دارد" : "ندارد"} · بانک: ${current.hasBank ? "انجام شده" : "انجام نشده"}.`;
          } else if (/(یارانه|subsidy|چقدر)/.test(qn)) {
            direct =
              locale === "en"
                ? `Subsidy sum for case ${current.id}: ${subsidy}.`
                : `جمع یارانه پرونده ${current.id}: ${subsidy.toLocaleString("fa-IR")}.`;
          } else {
            direct = formatArmaghanCaseAnswer(current, locale);
          }
          const msg = await appendMessage(chatSession.id, {
            role: "assistant",
            content: direct,
            confidence: 0.95,
          });
          trace.addStep({
            id: "intent-armaghan-followup",
            label: "Armaghan follow-up",
            labelFa: "پیگیری پرونده ارمغان",
            status: "ok",
            detail: `txn ${current.id}`,
          });
          return withCors(
            NextResponse.json({
              sessionId: chatSession.id,
              accessKey: chatSession.accessKey,
              message: msg.messages[msg.messages.length - 1],
              status: chatSession.status,
              handoffSuggested: false,
              skillsApplied: ["armaghan-case"],
            }),
          );
        }
      } catch (e) {
        console.error("[armaghan] follow-up failed", e);
        // Fall through to normal RAG rather than 500.
      }
    }

    // Request-status intent → Didban cookie workflow (passed / remaining steps)
    const statusIntent = detectRequestStatusIntent(text);
    let awaitingCookie = Boolean(session.skillState?.awaitingCookieId);
    const cookieFromText =
      statusIntent.cookieId ||
      (awaitingCookie ? extractCookieId(text) : null) ||
      null;

    // If we were waiting for a number but user asked something else, resume normal chat
    if (
      awaitingCookie &&
      !cookieFromText &&
      !statusIntent.isStatusIntent &&
      text.trim().length > 48
    ) {
      awaitingCookie = false;
      await patchSession(session.id, {
        skillState: {
          ...(session.skillState || {}),
          awaitingCookieId: false,
        },
      });
    }

    if (ticketsEnabled && (statusIntent.isStatusIntent || awaitingCookie)) {
      trace.beginStep();
      if (!cookieFromText) {
        await patchSession(session.id, {
          skillState: {
            ...(session.skillState || {}),
            awaitingCookieId: true,
          },
        });
        const ask =
          locale === "en"
            ? "Sure — I can check your request progress. Please send the tracking / Cookie number (e.g. 12345678)."
            : "حتماً — وضعیت و مراحل درخواست را بررسی می‌کنم. لطفاً شماره پیگیری / شماره پرونده را ارسال کنید (مثلاً ۱۲۳۴۵۶۷۸).";
        const msg = await appendMessage(session.id, {
          role: "assistant",
          content: ask,
          confidence: 1,
        });
        trace.addStep({
          id: "intent-request-status",
          label: "Request status intent",
          labelFa: "تشخیص پیگیری درخواست",
          status: "ok",
          detail: "Asked for CookieId",
          meta: { confidence: statusIntent.confidence },
        });
        const askTrace = trace.build({
          sessionId: session.id,
          appId: scopeAppId,
          question: text,
          provider: "didban-status",
          confidence: 1,
          handoffSuggested: false,
          status: session.status,
        });
        await saveAgentTrace(askTrace).catch(() => undefined);
        return withCors(
          NextResponse.json({
            sessionId: session.id,
            accessKey: session.accessKey,
            message: msg.messages[msg.messages.length - 1],
            status: session.status,
            handoffSuggested: false,
            skillsApplied: ["tickets", "request-status"],
            trace: askTrace,
          }),
        );
      }

      const lookup = await fetchDidbanCookieWorkflow(cookieFromText);
      const progress = lookup.progress;
      await patchSession(session.id, {
        skillState: {
          ...(session.skillState || {}),
          awaitingCookieId: false,
          lastCookieId: cookieFromText,
          ticketId: String(cookieFromText),
          ticketStatus: progress.isOpen ? "open" : "closed",
        },
      });

      // Optionally attach related ICF commission workflow when subject hints disability/commission
      const subjectBlob = `${progress.subject} ${progress.subjectClassName} ${text}`;
      const relatedWorkflow =
        workflowEnabled &&
        /معلول|کمیسیون|icf|توانبخش/i.test(subjectBlob)
          ? matchWorkflow({
              question: "گردش‌کار کمیسیون‌های پزشکی ICF",
              locale,
              faqIds: ["ICF-WF-001"],
            })
          : null;

      const content = formatRequestProgressAnswer(progress, locale);
      const msg = await appendMessage(session.id, {
        role: "assistant",
        content,
        confidence: lookup.ok ? 0.95 : 0.55,
        requestProgress: progress,
        ...(relatedWorkflow ? { workflow: relatedWorkflow } : {}),
      });
      trace.addStep({
        id: "intent-request-status",
        label: "Request status intent",
        labelFa: "تشخیص پیگیری درخواست",
        status: lookup.ok ? "ok" : "warn",
        detail: lookup.ok
          ? `Didban cookie ${cookieFromText} · passed=${progress.passed} remaining=${progress.remaining}`
          : `Didban fallback demo · ${lookup.error}`,
        meta: {
          cookieId: cookieFromText,
          source: progress.source,
          isOpen: progress.isOpen,
          passed: progress.passed,
          remaining: progress.remaining,
        },
      });
      const statusTrace = trace.build({
        sessionId: session.id,
        appId: scopeAppId,
        question: text,
        provider: "didban-status",
        confidence: lookup.ok ? 0.95 : 0.55,
        handoffSuggested: false,
        status: session.status,
      });
      await saveAgentTrace(statusTrace).catch(() => undefined);
      return withCors(
        NextResponse.json({
          sessionId: session.id,
          accessKey: session.accessKey,
          message: msg.messages[msg.messages.length - 1],
          status: session.status,
          handoffSuggested: false,
          requestProgress: progress,
          workflow: relatedWorkflow,
          skillsApplied: ["tickets", "request-status"],
          trace: statusTrace,
        }),
      );
    }

    invalidateKnowledgeCache();
    trace.beginStep();
    const toolLookup = await executeTool({
      name: "knowledge_lookup",
      role: "orchestrator",
      actorId: authSession?.user.id || session.id,
      args: {
        query: text,
        appId: scopeAppId,
        ...(categoryIds ? { categoryIds } : {}),
        topK: getRagTopK(),
        uploadVisibility,
        locale,
      },
    });
    let chunks = await retrieve(text, {
      topK: getRagTopK(),
      appId: scopeAppId,
      categoryIds,
      answersOnly: true,
      uploadVisibility,
      locale,
    });

    // Ground follow-up answers on the active Armaghan case (read-only SQL).
    const armaghanCtxId =
      liveSession.skillState?.lastArmaghanTxnId || activeArmaghanId || null;
    if (armaghanEnabled && armaghanCtxId) {
      try {
        const liveCase = await fetchArmaghanCaseById(armaghanCtxId);
        if (liveCase && liveCase.source === "armaghan") {
          const armaghanChunk: RetrievedChunk = {
            score: 1,
            chunkIndex: 0,
            chunkText: armaghanCaseContextBlock(liveCase),
            doc: {
              id: `armaghan-case-${liveCase.id}`,
              source: "faq",
              title: `ارمغان · ${liveCase.title}`,
              text: armaghanCaseContextBlock(liveCase),
              tags: ["armaghan", "read-only", "case"],
              appIds: ["*"],
              categoryIds: ["armaghan"],
              governance: {
                ...defaultGovernance(),
                status: "published",
                issuer: "ارمغان / DB_Mostamary",
                validity: "available_unvalidated",
                documentNumber: String(liveCase.id),
              },
              meta: {
                corpus: "armaghan",
                serverIp: "10.1.0.155",
                databaseName: "DB_Mostamary",
              },
            },
          };
          chunks = [armaghanChunk, ...chunks];
        }
      } catch (e) {
        console.error("[armaghan] context inject failed", e);
      }
    }

    const workflow = workflowEnabled
      ? matchWorkflow({
          question: text,
          locale,
          faqIds: chunks.map((c) => c.doc.id),
        })
      : null;
    trace.addStep({
      id: "retrieve",
      label: "Knowledge retrieval",
      labelFa: "بازیابی دانش",
      status: chunks.length ? "ok" : "warn",
      detail: chunks.length
        ? `Top ${chunks.length} chunk(s): ${chunks.map((c) => c.doc.title).join(" · ")}`
        : "No knowledge chunks matched",
      meta: {
        chunkCount: chunks.length,
        topScore: chunks[0] ? Number(chunks[0].score.toFixed(3)) : null,
        faqLocale: locale,
        workflowId: workflow?.id || null,
        categoryAcl: (categoryIds ?? ["*"]).join(","),
        uploadAcl: !enforceUploadAclForRag()
          ? "acl-bypassed-test"
          : uploadVisibility
            ? uploadVisibility.seeAllUploads
              ? "admin-all"
              : `user:${uploadVisibility.userKey}`
            : "uploads-excluded",
        toolOk: toolLookup.ok,
      },
    });

    trace.beginStep();
    const built = buildAnswer(text, chunks);
    trace.addStep({
      id: "lexical-answer",
      label: "Lexical answer draft",
      labelFa: "پاسخ اولیه واژگانی",
      status: built.confidence > 0 ? "ok" : "warn",
      detail: `Confidence ${(built.confidence * 100).toFixed(0)}% · handoffSuggested=${built.handoffSuggested}`,
      meta: { confidence: built.confidence, handoffSuggested: built.handoffSuggested },
    });

    let content = built.content;
    let confidence = built.confidence;
    let handoffSuggested = built.handoffSuggested;
    let citations = built.citations;
    let provider: "ollama" | "openai" | "copilot" | "lexical" = "lexical";
    let ollamaModel: string | undefined;
    let openaiModel: string | undefined;
    let copilotModel: string | undefined;
    const tableAnswer = answerFromUploadTableFacts(text, chunks);
    const llmChunks = trimChunksForLlm(chunks, text);

    trace.beginStep();
    if (tableAnswer) {
      content = tableAnswer;
      confidence = Math.max(confidence, 0.86);
      handoffSuggested = false;
      citations = citations.filter((c) =>
        chunks.some(
          (chunk) =>
            chunk.doc.id === c.id && chunk.doc.meta?.origin === "upload",
        ),
      );
      if (!citations.length) {
        citations = chunks
          .filter((chunk) => chunk.doc.meta?.origin === "upload")
          .slice(0, 3)
          .map((chunk) => ({
            id: chunk.doc.id,
            title: chunk.doc.title,
            source: chunk.doc.source,
            score: chunk.score,
            status: chunk.doc.governance.status,
            excerpt: (chunk.chunkText || "").slice(0, 220),
          }));
      }
      provider = "lexical";
      trace.addStep({
        id: "llm-generate",
        label: "Table total extraction",
        labelFa: "استخراج جمع جدول",
        status: "ok",
        detail: "Answered from uploaded budget summary row",
      });
    } else if (selectedProvider === "copilot") {
      const llm = await generateWithCopilot({
        question: text,
        chunks: llmChunks,
        appId: scopeAppId,
        model: requestedModel || undefined,
      });
      if (llm.content) {
        content = llm.content;
        provider = "copilot";
        copilotModel = llm.model;
        if (/نمی[‌ ]?دانم|کارشناس زنده|اطمینان ندارم/i.test(llm.content)) {
          handoffSuggested = true;
        }
        trace.addStep({
          id: "llm-generate",
          label: "LLM generation",
          labelFa: "تولید با مدل زبانی",
          status: "ok",
          detail: `Copilot · ${llm.model ?? "default"}`,
          meta: { provider: "copilot", model: llm.model ?? null },
        });
      } else {
        console.error("[copilot generation]", llm.error);
        trace.addStep({
          id: "llm-generate",
          label: "LLM generation",
          labelFa: "تولید با مدل زبانی",
          status: "error",
          detail: llm.error ?? "Copilot failed",
        });
        return withCors(
          NextResponse.json(
            {
              error: llm.error ?? "GitHub Copilot could not generate a response.",
              sessionId: session.id,
            },
            { status: 502 },
          ),
        );
      }
    } else if (selectedProvider === "openai") {
      const openaiCfg = getOpenAiCompatibleConfig();
      const llm = await generateWithOpenAiCompatible({
        question: text,
        chunks: llmChunks,
        appId: scopeAppId,
        config: openaiCfg,
        model: requestedModel || undefined,
      });
      if (llm.used && llm.content) {
        content = llm.content;
        provider = "openai";
        openaiModel = llm.model;
        if (!chunks.length) {
          confidence = 0;
          handoffSuggested = true;
        }
        if (/نمی[‌ ]?دانم|کارشناس زنده|اطمینان ندارم/i.test(llm.content)) {
          handoffSuggested = true;
        }
        trace.addStep({
          id: "llm-generate",
          label: "LLM generation",
          labelFa: "تولید با مدل زبانی",
          status: "ok",
          detail: `OpenAI-compatible · ${llm.model}`,
          meta: { provider: "openai", model: llm.model ?? null },
        });
      } else {
        console.error("[openai-compatible generation]", llm.error);
        trace.addStep({
          id: "llm-generate",
          label: "LLM generation",
          labelFa: "تولید با مدل زبانی",
          status: "error",
          detail: llm.error ?? "OpenAI-compatible failed",
        });
        return withCors(
          NextResponse.json(
            {
              error: llm.error ?? "OpenAI-compatible provider could not generate a response.",
              sessionId: session.id,
            },
            { status: 502 },
          ),
        );
      }
    } else {
      const ollamaCfg = getOllamaConfig();
      if (ollamaCfg.enabled && chunks.length > 0) {
        const llm = await generateWithOllama({
          question: text,
          chunks: llmChunks,
          appId: scopeAppId,
          config: ollamaCfg,
          model: requestedModel || undefined,
        });
        if (llm.usedOllama && llm.content) {
          content = llm.content;
          provider = "ollama";
          ollamaModel = llm.model;
          if (/نمی[‌ ]?دانم|کارشناس زنده|اطمینان ندارم/i.test(llm.content)) {
            handoffSuggested = true;
          }
          trace.addStep({
            id: "llm-generate",
            label: "LLM generation",
            labelFa: "تولید با مدل زبانی",
            status: "ok",
            detail: `Ollama · ${llm.model}`,
            meta: { provider: "ollama", model: llm.model ?? null },
          });
        } else {
          trace.addStep({
            id: "llm-generate",
            label: "LLM generation",
            labelFa: "تولید با مدل زبانی",
            status: "warn",
            detail: llm.error
              ? `Ollama failed — lexical draft kept (${llm.error})`
              : "Ollama unused — lexical draft kept",
          });
          if (llm.error) console.warn("[ollama fallback]", llm.error);
        }
      } else if (ollamaCfg.enabled && chunks.length === 0) {
        const llm = await generateWithOllama({
          question: text,
          chunks: [],
          appId: scopeAppId,
          config: ollamaCfg,
          model: requestedModel || undefined,
        });
        if (llm.usedOllama && llm.content) {
          content = llm.content;
          provider = "ollama";
          ollamaModel = llm.model;
          confidence = 0;
          handoffSuggested = true;
          trace.addStep({
            id: "llm-generate",
            label: "LLM generation",
            labelFa: "تولید با مدل زبانی",
            status: "warn",
            detail: `Ollama with empty context · ${llm.model}`,
            meta: { provider: "ollama", model: llm.model ?? null },
          });
        } else {
          trace.addStep({
            id: "llm-generate",
            label: "LLM generation",
            labelFa: "تولید با مدل زبانی",
            status: "skip",
            detail: "No chunks and Ollama abstained/failed — lexical abstention",
          });
        }
      } else {
        trace.addStep({
          id: "llm-generate",
          label: "LLM generation",
          labelFa: "تولید با مدل زبانی",
          status: "skip",
          detail: "Ollama disabled or unavailable — using lexical draft",
        });
      }
    }

    trace.beginStep();
    // Reject model echoes of the user question (FAQ evidence often contains the Q line)
    const echoed = isEchoOfQuestion(content, text);
    if (echoed) {
      if (!built.abstained && !isEchoOfQuestion(built.content, text)) {
        content = built.content;
        confidence = built.confidence;
        handoffSuggested = built.handoffSuggested;
        citations = built.citations;
        provider = "lexical";
      } else {
        content =
          locale === "en"
            ? "I could not produce a reliable answer distinct from your question. I can connect you to a live agent."
            : "پاسخ معتبری جدا از متن سؤال تولید نشد. می‌توانم شما را به کارشناس زنده وصل کنم.";
        confidence = 0;
        handoffSuggested = true;
        citations = [];
      }
      trace.addStep({
        id: "echo-guard",
        label: "Echo guard",
        labelFa: "جلوگیری از تکرار سؤال",
        status: "warn",
        detail: "Model/draft repeated the user question — fell back",
      });
    }

    const verification = verifyClaimsAgainstEvidence(content, chunks, citations);
    const gated = applyClaimGate(content, verification);
    if (gated.blocked) {
      // Prefer grounded lexical FAQ answer over a hard block that leaves users empty-handed
      if (!built.abstained && !isEchoOfQuestion(built.content, text)) {
        content = built.content;
        confidence = Math.max(built.confidence, 0.35);
        handoffSuggested = built.handoffSuggested || true;
        citations = built.citations;
        provider = "lexical";
      } else {
        content = gated.content;
      confidence = 0;
      citations = [];
        handoffSuggested = true;
      }
    } else {
      content = gated.content;
      if (verification.groundedCitationIds?.length) {
        const grounded = new Set(verification.groundedCitationIds);
        citations = citations.filter((c) => grounded.has(c.id));
    }
    if (gated.handoffSuggested) handoffSuggested = true;
    }
    // Final echo check after gate/fallback
    if (isEchoOfQuestion(content, text)) {
      content =
        locale === "en"
          ? "I could not produce a reliable answer distinct from your question. I can connect you to a live agent."
          : "پاسخ معتبری جدا از متن سؤال تولید نشد. می‌توانم شما را به کارشناس زنده وصل کنم.";
      confidence = 0;
      handoffSuggested = true;
      citations = [];
    }
    trace.addStep({
      id: "verify-claims",
      label: "Claim verification",
      labelFa: "راستی‌آزمایی ادعاها",
      status: verification.ok && !echoed ? "ok" : "warn",
      detail: gated.blocked
        ? "Unsupported claims blocked — lexical fallback attempted"
        : echoed
          ? "Echo rejected"
        : `supported=${verification.supportedCount} unsupported=${verification.unsupportedCount}`,
      meta: {
        ok: verification.ok,
        blocked: gated.blocked,
        echoed,
        grounded: verification.groundedCitationIds.join(","),
      },
    });

    const skillsApplied: string[] = [];
    if (workflow) skillsApplied.push("workflow");

    // Tickets / recommend / custom skills enrich the answer
    let skillState = session.skillState;
    if (ticketsEnabled) {
      const ticketsSkill = chatSkills.byKey.get("tickets");
      if (ticketsSkill) {
        const ticket = applyTicketsSkill({
          skill: ticketsSkill,
          locale,
          text,
          state: skillState,
        });
        if (ticket) {
          content = `${content}\n\n${ticket.note}`;
          skillState = ticket.state;
          skillsApplied.push("tickets");
        }
      }
    }
    if (recommendEnabled) {
      const recommendSkill = chatSkills.byKey.get("recommend");
      if (recommendSkill) {
        const tip = applyRecommendSkill({
          skill: recommendSkill,
          locale,
          text,
        });
        if (tip) {
          content = `${content}\n\n${tip}`;
          skillsApplied.push("recommend");
        }
      }
    }
    const customNotes = applyCustomSkills({
      customs: chatSkills.customs,
      locale,
      text,
    });
    for (const note of customNotes) {
      content = `${content}\n\n${note}`;
      skillsApplied.push("custom");
    }
    if (skillState !== session.skillState) {
      await patchSession(session.id, { skillState });
    }

    // Transfer skill gates auto-queue and handoff suggestion
    const transferSkill = chatSkills.byKey.get("transfer");
    const autoOnLow =
      transferSkill?.config.autoOnLowConfidence !== false;
    if (!transferEnabled) {
      handoffSuggested = false;
    } else if (handoffSuggested) {
      skillsApplied.push("transfer");
    }

    trace.beginStep();
    if (transferEnabled && autoOnLow && confidence === 0) {
      await setSessionStatus(session.id, "waiting_agent");
      if (!skillsApplied.includes("transfer")) skillsApplied.push("transfer");
    } else if (!transferEnabled && confidence === 0) {
      // Stay with bot when transfer skill is off
      handoffSuggested = false;
    }
    trace.addStep({
      id: "handoff-decide",
      label: "Handoff decision",
      labelFa: "تصمیم ارجاع",
      status: handoffSuggested || (transferEnabled && confidence === 0) ? "warn" : "ok",
      detail: !transferEnabled
        ? "Transfer skill disabled"
        : confidence === 0
          ? "Queued for live agent (confidence=0)"
          : handoffSuggested
            ? "Handoff suggested to user"
            : "Stay with bot",
      meta: {
        confidence,
        handoffSuggested,
        transferEnabled,
        queued: transferEnabled && autoOnLow && confidence === 0,
        skillsApplied: skillsApplied.join(","),
      },
    });

    trace.beginStep();
    const assistant = await appendMessage(session.id, {
      id: randomUUID(),
      role: "assistant",
      content,
      confidence,
      sources: citations,
      ...(workflow ? { workflow } : {}),
    });
    trace.addStep({
      id: "persist",
      label: "Persist reply",
      labelFa: "ذخیره پاسخ",
      status: "ok",
      detail: "Assistant message saved with sources",
    });

    const fresh = await getSession(session.id);
    const model = ollamaModel ?? openaiModel ?? copilotModel ?? null;
    const builtTrace = trace.build({
      sessionId: session.id,
      appId: scopeAppId,
      question: text,
      provider,
      model,
      confidence,
      handoffSuggested,
      status: fresh!.status,
    });
    await saveAgentTrace(builtTrace).catch(() => undefined);

    const lastMessage = {
      ...assistant.messages[assistant.messages.length - 1],
      ...(workflow ? { workflow } : {}),
    };
    if (workflow && !/گردش‌کار|workflow|نمودار|چارت|مراحل/i.test(content)) {
      lastMessage.content = `${content}\n\n${
        locale === "en"
          ? "Workflow chart from the ICF guide is shown below."
          : "نمودار گردش‌کار بر اساس راهنمای ICF در ادامه آمده است."
      }`;
    }
    const response = {
      sessionId: session.id,
      accessKey: session.accessKey,
      message: lastMessage,
      status: fresh!.status,
      handoffSuggested,
      provider,
      ollamaModel: ollamaModel ?? null,
      openaiModel: openaiModel ?? null,
      copilotModel: copilotModel ?? null,
      workflow: workflow ?? null,
      skillsApplied,
      trace: builtTrace,
    } satisfies ChatApiResponse & {
      provider: "ollama" | "openai" | "copilot" | "lexical";
      ollamaModel: string | null;
      openaiModel: string | null;
      copilotModel: string | null;
      workflow: typeof workflow;
      skillsApplied: string[];
      trace: typeof builtTrace;
    };
    return withCors(NextResponse.json(response));
  } catch (err) {
    console.error("[chat]", err);
    const detail = err instanceof Error ? err.message : String(err);
    return withCors(
      NextResponse.json(
        {
          error: "خطای داخلی سرور",
          detail: process.env.NODE_ENV === "production" ? undefined : detail,
        },
        { status: 500 },
      ),
    );
  }
}

export async function GET(req: Request) {
  const withCors = (res: NextResponse) => applyCors(req, res);
  const { searchParams } = new URL(req.url);
  const sessionId = searchParams.get("sessionId");
  if (!sessionId) {
    return withCors(NextResponse.json({ error: "sessionId لازم است" }, { status: 400 }));
  }
  const session = await getSession(sessionId);
  if (!session) {
    return withCors(NextResponse.json({ error: "جلسه پیدا نشد" }, { status: 404 }));
  }
  const allowed = await canAccessChatSession(req, session);
  if (!allowed) {
    return withCors(
      NextResponse.json(
        { error: "دسترسی به این گفتگو مجاز نیست" },
        { status: 403 },
      ),
    );
  }
  const asOperator = await isChatOperator(req);
  return withCors(
    NextResponse.json(
      sessionForClient(session, { includeAccessKey: !asOperator }),
    ),
  );
}
