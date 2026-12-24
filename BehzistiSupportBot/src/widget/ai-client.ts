import type { ChatSendResponse, SupportChatConfig, WidgetMessage, WidgetSessionStatus } from "./types";

function joinUrl(base: string, path: string) {
  return `${base.replace(/\/$/, "")}${path.startsWith("/") ? path : `/${path}`}`;
}

export type FaqItem = {
  id: string;
  title: string;
  question: string;
  answerPreview?: string;
  tags?: string[];
  category?: string;
  corpus?: string;
  sourceTag?: string;
  sourceLabel?: string;
};

export type AiClient = {
  sendMessage: (args: {
    sessionId: string | null;
    accessKey?: string | null;
    message: string;
    userLabel?: string;
    visitor?: { name: string; contact: string };
    model?: string;
  }) => Promise<ChatSendResponse>;
  getSession: (
    sessionId: string,
    accessKey?: string | null,
  ) => Promise<{
    id: string;
    status: WidgetSessionStatus;
    messages: WidgetMessage[];
    accessKey?: string;
  }>;
  requestHandoff: (sessionId: string) => Promise<{
    id: string;
    status: WidgetSessionStatus;
    messages: WidgetMessage[];
  }>;
  listFaqs: (limit?: number) => Promise<FaqItem[]>;
};

export function createAiClient(config: SupportChatConfig): AiClient {
  const headers: HeadersInit = {
    "Content-Type": "application/json",
    "X-App-Id": config.appId,
    ...(config.headers ?? {}),
  };

  return {
    async sendMessage({ sessionId, accessKey, message, userLabel, visitor, model }) {
      const res = await fetch(joinUrl(config.apiBaseUrl, "/api/chat"), {
        method: "POST",
        headers: {
          ...headers,
          ...(accessKey ? { "X-Chat-Access-Key": accessKey } : {}),
        },
        body: JSON.stringify({
          sessionId,
          accessKey: accessKey || undefined,
          message,
          userLabel: userLabel ?? visitor?.name ?? config.userLabel,
          appId: config.appId,
          ...(model ? { model } : {}),
          ...(visitor ? { visitor } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "خطا در ارتباط با لایه هوش مصنوعی");
      return data as ChatSendResponse;
    },

    async getSession(sessionId, accessKey) {
      const q = new URLSearchParams({
        sessionId,
        appId: config.appId,
      });
      if (accessKey) q.set("accessKey", accessKey);
      const res = await fetch(
        joinUrl(config.apiBaseUrl, `/api/chat?${q}`),
        {
          headers: {
            ...headers,
            ...(accessKey ? { "X-Chat-Access-Key": accessKey } : {}),
          },
        },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "جلسه پیدا نشد");
      return data;
    },

    async requestHandoff(sessionId) {
      const res = await fetch(joinUrl(config.apiBaseUrl, "/api/handoff"), {
        method: "POST",
        headers,
        body: JSON.stringify({
          action: "request",
          sessionId,
          appId: config.appId,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "خطا در ارجاع به کارشناس");
      return data;
    },

    async listFaqs(limit = 12) {
      const q = new URLSearchParams({
        appId: config.appId,
        source: "faq",
        limit: String(limit),
      });
      const res = await fetch(joinUrl(config.apiBaseUrl, `/api/knowledge?${q}`), {
        headers,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "خطا در دریافت FAQ");
      return ((data.faqs ?? []) as FaqItem[]).map((f) => {
        const corpus =
          f.corpus ||
          f.sourceTag ||
          (f.id.startsWith("didban-")
            ? "didban"
            : f.id.startsWith("ICF") || f.id.startsWith("icf-")
              ? "icf"
              : "general");
        return {
          ...f,
          corpus,
          sourceTag: corpus,
          sourceLabel:
            f.sourceLabel ||
            (corpus === "didban"
              ? "دیده‌بان"
              : corpus === "icf"
                ? "ICF"
                : "دانشنامه"),
        };
      });
    },
  };
}
