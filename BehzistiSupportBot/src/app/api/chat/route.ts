import { NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { invalidateKnowledgeCache } from "@/lib/knowledge";
import { buildAnswer, retrieve, wantsHuman } from "@/lib/rag";
import { generateWithOllama, getOllamaConfig } from "@/lib/ollama";
import {
  generateWithOpenAiCompatible,
  getOpenAiCompatibleConfig,
} from "@/lib/openai-compatible";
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
import { resolveUploadVisibility } from "@/lib/upload-visibility";

export const runtime = "nodejs";

export async function OPTIONS(req: Request) {
  return corsPreflight(req);
}

export async function POST(req: Request) {
  const withCors = (res: NextResponse) => applyCors(req, res);
  const trace = new TraceBuilder();
  try {
    const body = (await req.json()) as {
      sessionId?: string;
      accessKey?: string;
      message?: string;
      userLabel?: string;
      appId?: string;
    };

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

    trace.beginStep();
    if (wantsHuman(text)) {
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
      detail: "No explicit live-agent request",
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

    const scopeAppId = session.appId || appId;
    const authSession = await getOptionalAuth(req);
    const categoryIds = await resolveCategoryIds({
      user: authSession?.user,
      appId: scopeAppId,
    });
    const uploadVisibility = await resolveUploadVisibility(authSession);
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
        topK: 3,
        uploadVisibility,
      },
    });
    const chunks = await retrieve(text, {
      topK: 3,
      appId: scopeAppId,
      categoryIds,
      answersOnly: true,
      uploadVisibility,
    });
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
        categoryAcl: (categoryIds ?? ["*"]).join(","),
        uploadAcl: uploadVisibility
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

    trace.beginStep();
    if (selectedProvider === "copilot") {
      const llm = await generateWithCopilot({
        question: text,
        chunks,
        appId: scopeAppId,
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
        chunks,
        appId: scopeAppId,
        config: openaiCfg,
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
          chunks,
          appId: scopeAppId,
          config: ollamaCfg,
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
    const verification = verifyClaimsAgainstEvidence(content, chunks, citations);
    const gated = applyClaimGate(content, verification);
    content = gated.content;
    if (gated.blocked) {
      confidence = 0;
      citations = [];
    } else if (verification.groundedCitationIds?.length) {
      // Align with orchestrator: only return evidence-backed citations
      const grounded = new Set(verification.groundedCitationIds);
      citations = citations.filter((c) => grounded.has(c.id));
    }
    if (gated.handoffSuggested) handoffSuggested = true;
    trace.addStep({
      id: "verify-claims",
      label: "Claim verification",
      labelFa: "راستی‌آزمایی ادعاها",
      status: verification.ok ? "ok" : "warn",
      detail: gated.blocked
        ? "Unsupported claims blocked"
        : `supported=${verification.supportedCount} unsupported=${verification.unsupportedCount}`,
      meta: {
        ok: verification.ok,
        blocked: gated.blocked,
        grounded: verification.groundedCitationIds.join(","),
      },
    });

    trace.beginStep();
    if (confidence === 0) {
      await setSessionStatus(session.id, "waiting_agent");
    }
    trace.addStep({
      id: "handoff-decide",
      label: "Handoff decision",
      labelFa: "تصمیم ارجاع",
      status: handoffSuggested || confidence === 0 ? "warn" : "ok",
      detail:
        confidence === 0
          ? "Queued for live agent (confidence=0)"
          : handoffSuggested
            ? "Handoff suggested to user"
            : "Stay with bot",
      meta: { confidence, handoffSuggested, queued: confidence === 0 },
    });

    trace.beginStep();
    const assistant = await appendMessage(session.id, {
      id: randomUUID(),
      role: "assistant",
      content,
      confidence,
      sources: citations,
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

    const response = {
      sessionId: session.id,
      accessKey: session.accessKey,
      message: assistant.messages[assistant.messages.length - 1],
      status: fresh!.status,
      handoffSuggested,
      provider,
      ollamaModel: ollamaModel ?? null,
      openaiModel: openaiModel ?? null,
      copilotModel: copilotModel ?? null,
      trace: builtTrace,
    } satisfies ChatApiResponse & {
      provider: "ollama" | "openai" | "copilot" | "lexical";
      ollamaModel: string | null;
      openaiModel: string | null;
      copilotModel: string | null;
      trace: typeof builtTrace;
    };
    return withCors(NextResponse.json(response));
  } catch (err) {
    console.error(err);
    return withCors(NextResponse.json({ error: "خطای داخلی سرور" }, { status: 500 }));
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
