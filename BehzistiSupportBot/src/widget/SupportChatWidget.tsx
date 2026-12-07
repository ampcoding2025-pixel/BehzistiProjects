"use client";

import { useEffect, useMemo, useState } from "react";
import { createAiClient, type FaqItem } from "./ai-client";
import type { SupportChatConfig, WidgetMessage, WidgetSessionStatus } from "./types";
import { AgentChatPanel, type AgentChatMessage } from "@/components/AgentChatPanel";
import { useLocale } from "@/lib/i18n/locale";
import "./support-chat-widget.css";

/** Fallback only from Didban frequent topics (not sample/AiTicket FAQs). */
const FALLBACK_FAQS: FaqItem[] = [
  {
    id: "didban-faq-001",
    title: "حق پرستاری",
    question: "وضعیت درخواست حق پرستاری برای معلولیت شدید چگونه پیگیری می‌شود؟",
  },
  {
    id: "didban-faq-009",
    title: "واریز مستمری",
    question: "چرا مستمری توانبخشی واریز نشده است؟",
  },
  {
    id: "didban-faq-003",
    title: "کمک موردی",
    question: "کمک موردی توانبخشی کی پرداخت می‌شود؟",
  },
  {
    id: "didban-faq-010",
    title: "وام اشتغال",
    question: "چرا وام اشتغال توانبخشی پرداخت یا تأیید نشد؟",
  },
];

export type SupportChatWidgetProps = SupportChatConfig & {
  className?: string;
  logoSrc?: string;
  /** Show FAQ list inside chat (default true) */
  showFaqs?: boolean;
};

function toPanelMessages(messages: WidgetMessage[]): AgentChatMessage[] {
  return messages
    .filter((m) => m.role === "user" || m.role === "assistant" || m.role === "agent")
    .map((m) => ({
      id: m.id,
      role: m.role === "user" ? "user" : "assistant",
      content: m.content,
    }));
}

export function SupportChatWidget(props: SupportChatWidgetProps) {
  const { locale, t } = useLocale();
  const fa = locale === "fa";
  const {
    apiBaseUrl,
    appId,
    title,
    subtitle,
    userLabel,
    primaryColor = "#00BAD1",
    defaultOpen = false,
    position = "bottom-right",
    headers,
    onHandoff,
    className,
    logoSrc,
    showFaqs = true,
  } = props;

  const resolvedTitle = title || t.nav.aiAgent;
  const resolvedSubtitle =
    subtitle ||
    (fa ? "سازمان بهزیستی کشور" : "State Welfare Organization");
  const welcome =
    fa
      ? "سلام! من دستیار دانش سازمانی هستم. سؤال خود را بپرسید یا یکی از پرسش‌های متداول زیر را انتخاب کنید."
      : "Hello! I’m the organizational knowledge assistant. Ask a question or pick a FAQ below.";

  const client = useMemo(
    () =>
      createAiClient({
        apiBaseUrl,
        appId,
        userLabel,
        headers,
      }),
    [apiBaseUrl, appId, userLabel, headers],
  );

  const [open, setOpen] = useState(defaultOpen);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<WidgetMessage[]>([]);
  const [status, setStatus] = useState<WidgetSessionStatus>("bot");
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [handoffSuggested, setHandoffSuggested] = useState(false);
  const [faqs, setFaqs] = useState<FaqItem[]>(FALLBACK_FAQS);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setMessages([
      {
        id: "welcome",
        role: "assistant",
        content: welcome,
        createdAt: "0",
      },
    ]);
  }, [welcome]);

  const showFaqPanel = showFaqs && status === "bot" && messages.length <= 3 && !busy;

  useEffect(() => {
    if (!open || !showFaqs) return;
    let cancelled = false;
    (async () => {
      try {
        const items = await client.listFaqs(12);
        if (!cancelled && items.length) setFaqs(items);
      } catch {
        /* keep fallback */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, showFaqs, client]);

  useEffect(() => {
    if (!sessionId || !open) return;
    if (status !== "waiting_agent" && status !== "with_agent") return;
    const tmr = setInterval(async () => {
      try {
        const data = await client.getSession(sessionId);
        setMessages(data.messages);
        setStatus(data.status);
      } catch {
        /* ignore poll errors */
      }
    }, 2500);
    return () => clearInterval(tmr);
  }, [sessionId, status, open, client]);

  async function send(text: string) {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setInput("");
    setError(null);
    setMessages((m) => [
      ...m,
      {
        id: `tmp-${Date.now()}`,
        role: "user",
        content: trimmed,
        createdAt: new Date().toISOString(),
      },
    ]);

    try {
      const data = await client.sendMessage({
        sessionId,
        message: trimmed,
        userLabel,
      });
      setSessionId(data.sessionId);
      setStatus(data.status);
      setHandoffSuggested(Boolean(data.handoffSuggested));
      if (data.handoffSuggested) onHandoff?.(data.sessionId);

      const session = await client.getSession(data.sessionId);
      setMessages(session.messages);
      setStatus(session.status);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : fa
            ? "خطا در ارتباط با لایه هوش مصنوعی"
            : "AI connection error",
      );
    } finally {
      setBusy(false);
    }
  }

  async function requestHandoff() {
    if (!sessionId || busy) return;
    setBusy(true);
    try {
      const session = await client.requestHandoff(sessionId);
      setMessages(session.messages);
      setStatus(session.status);
      setHandoffSuggested(false);
      onHandoff?.(sessionId);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : fa
            ? "خطا در ارجاع"
            : "Handoff error",
      );
    } finally {
      setBusy(false);
    }
  }

  const isRight = position === "bottom-right";
  const styleVars = {
    ["--bzw-primary" as string]: primaryColor,
    ["--bzw-primary-soft" as string]: `${primaryColor}40`,
  };

  const quickChips = showFaqPanel
    ? faqs.slice(0, 8).map((f) => f.question)
    : undefined;

  return (
    <div className={`bzw-root ${className ?? ""}`} style={styleVars} data-app-id={appId}>
      {open && (
        <section
          className={`bzw-panel bzw-panel--lg ${isRight ? "is-right" : ""}`}
          role="dialog"
          aria-label={resolvedTitle}
        >
          <button
            type="button"
            className="bzw-panel__close"
            aria-label={fa ? "بستن" : "Close"}
            onClick={() => setOpen(false)}
          >
            ×
          </button>
          <AgentChatPanel
            variant="panel"
            className="bzw-agent-chat"
            title={resolvedTitle}
            subtitle={resolvedSubtitle}
            logoSrc={logoSrc}
            messages={toPanelMessages(messages)}
            input={input}
            onInputChange={setInput}
            onSend={(text) => void send(text)}
            busy={busy}
            error={error}
            quickReplies={quickChips}
            footer={
              sessionId &&
              (handoffSuggested || status === "bot") &&
              status !== "with_agent" ? (
                <div className="bzw-handoff bzw-handoff--in-panel">
                  <span>
                    {fa
                      ? "پاسخ موردنظرتان را دریافت نکردید؟"
                      : "Didn’t get the answer you needed?"}
                  </span>
                  <button
                    type="button"
                    className="bzw-btn ghost"
                    disabled={busy}
                    onClick={() => void requestHandoff()}
                  >
                    {fa ? "گفتگو با پشتیبانی" : "Talk to support"}
                  </button>
                </div>
              ) : null
            }
          />
        </section>
      )}

      {!open && (
        <div className={`bzw-launcher-wrap ${isRight ? "is-right" : ""}`}>
          <button
            type="button"
            className="bzw-launcher"
            aria-label={fa ? "باز کردن گفتگو" : "Open chat"}
            aria-expanded={false}
            onClick={() => setOpen(true)}
          >
            <span className="bzw-ping" aria-hidden />
            <span className="bzw-ping is-delay" aria-hidden />
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5 7.4 7.4 0 0 1-3.6-.9L4 20l1.9-4.9a7.5 7.5 0 1 1 14.1-3.6Z"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M8.5 11.5h.01M12.5 11.5h.01M16.5 11.5h.01"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>
      )}
    </div>
  );
}
