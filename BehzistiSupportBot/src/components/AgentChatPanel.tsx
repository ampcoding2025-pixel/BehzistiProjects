"use client";

import {
  FormEvent,
  KeyboardEvent,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useLocale } from "@/lib/i18n/locale";
import type { WorkflowChart as WorkflowChartData } from "@/lib/workflows";
import type { RequestProgress } from "@/lib/didban/cookie-workflow";
import { WorkflowChart } from "@/components/WorkflowChart";
import { RequestProgressChart } from "@/components/RequestProgressChart";
import {
  CollectVisitorForm,
  type VisitorInfo,
} from "@/components/CollectVisitorForm";
import "@/app/knowledge/launch-guide.css";
import "@/app/knowledge/profile.css";
import "@/components/workflow-chart.css";

export type AgentChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  workflow?: WorkflowChartData | null;
  requestProgress?: RequestProgress | null;
};

export type CollectFormConfig = {
  enabled: boolean;
  completed: boolean;
  visitor?: Partial<VisitorInfo>;
  onSubmit: (info: VisitorInfo) => void;
};

type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

function getSpeechRecognition(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === "undefined") return null;
  const w = window as Window & {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

type Props = {
  /** Override locale dir; defaults to app locale (fa → rtl, en → ltr). */
  dir?: "rtl" | "ltr";
  title?: string;
  subtitle?: string;
  logoSrc?: string;
  messages: AgentChatMessage[];
  input: string;
  onInputChange: (value: string) => void;
  onSend: (text: string) => void;
  busy?: boolean;
  placeholder?: string;
  sendLabel?: string;
  typingLabel?: string;
  readLabel?: string;
  micLabel?: string;
  micStopLabel?: string;
  error?: string | null;
  quickReplies?: string[];
  className?: string;
  footer?: ReactNode;
  /** overlay = absolute fill (Launch guide / Profile); panel = relative fill (Playground) */
  variant?: "overlay" | "panel";
  showMic?: boolean;
  showHeader?: boolean;
  /** Inline visitor form (collect skill) — not separate chat turns */
  collectForm?: CollectFormConfig | null;
};

export function AgentChatPanel({
  dir: dirProp,
  title: titleProp,
  subtitle: subtitleProp,
  logoSrc = "/behzisti-logo.png",
  messages,
  input,
  onInputChange,
  onSend,
  busy = false,
  placeholder: placeholderProp,
  sendLabel: sendLabelProp,
  typingLabel: typingLabelProp,
  readLabel: readLabelProp,
  micLabel: micLabelProp,
  micStopLabel: micStopLabelProp,
  error = null,
  quickReplies,
  className,
  footer,
  variant = "panel",
  showMic = true,
  showHeader = true,
  collectForm = null,
}: Props) {
  const { locale, dir: localeDir, t } = useLocale();
  const dir = dirProp ?? localeDir;
  const fa = locale === "fa";

  const title = titleProp ?? t.nav.aiAgent;
  const subtitle =
    subtitleProp ?? (fa ? "دستیار هوش مصنوعی" : "AI Assistant");
  const placeholder =
    placeholderProp ?? t.playground.writeMessage ?? (fa ? "پیام بنویسید…" : "Write a message…");
  const sendLabel =
    sendLabelProp ?? t.launchGuide.sendMessage ?? (fa ? "ارسال پیام" : "Send message");
  const typingLabel =
    typingLabelProp ?? t.playground.typing ?? (fa ? "در حال نوشتن…" : "Typing…");
  const searchingLabel =
    t.playground.searching ?? (fa ? "در حال جستجو در دانش…" : "Searching knowledge…");
  const thinkingLabel =
    t.playground.thinking ?? (fa ? "در حال فکر کردن…" : "Thinking…");
  const readLabel = readLabelProp ?? (fa ? "خوانده شد" : "Read");
  const micLabel = micLabelProp ?? (fa ? "ورودی صوتی" : "Voice input");
  const micStopLabel = micStopLabelProp ?? (fa ? "توقف ضبط" : "Stop recording");

  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const [listening, setListening] = useState(false);
  const [statusPhase, setStatusPhase] = useState<
    "searching" | "thinking" | "typing"
  >("searching");

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, busy, statusPhase]);

  useEffect(() => {
    if (!busy) {
      setStatusPhase("searching");
      return;
    }
    setStatusPhase("searching");
    const t1 = window.setTimeout(() => setStatusPhase("thinking"), 900);
    const t2 = window.setTimeout(() => setStatusPhase("typing"), 2200);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [busy]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
      recognitionRef.current = null;
    };
  }, []);

  function submit(text: string) {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    onSend(trimmed);
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    submit(input);
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submit(input);
    }
  }

  function toggleVoice() {
    const Ctor = getSpeechRecognition();
    if (!Ctor) {
      onInputChange(
        input ||
          (fa
            ? "مرورگر شما از ورودی صوتی پشتیبانی نمی‌کند."
            : "Voice input is not supported in this browser."),
      );
      return;
    }
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      recognitionRef.current = null;
      setListening(false);
      return;
    }
    const recognition = new Ctor();
    recognition.lang = fa ? "fa-IR" : "en-US";
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      const transcript = Array.from(event.results)
        .map((r) => r[0]?.transcript || "")
        .join(" ")
        .trim();
      if (transcript) {
        onInputChange(input ? `${input} ${transcript}` : transcript);
      }
    };
    recognition.onerror = () => {
      setListening(false);
      recognitionRef.current = null;
    };
    recognition.onend = () => {
      setListening(false);
      recognitionRef.current = null;
    };
    recognitionRef.current = recognition;
    setListening(true);
    try {
      recognition.start();
    } catch {
      setListening(false);
      recognitionRef.current = null;
    }
  }

  return (
    <div
      data-testid="maximized"
      id="chat-widget-maximized"
      dir={dir}
      lang={locale}
      className={`lg-widget${variant === "panel" ? " lg-widget--panel" : ""}${className ? ` ${className}` : ""}`}
      role="presentation"
    >
      <div role="main" className="lg-widget__main">
        {showHeader ? (
          <div className="lg-widget__top">
            <div
              aria-labelledby="agent-chat-panel-aria"
              data-testid="agent-bar"
              id="agent-bar"
              className="lg-widget__agent-bar"
            >
              <div className="lg-widget__agent-bar-inner">
                <div data-testid="agent-avatar" className="lg-widget__avatar-wrap">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    alt={title}
                    draggable={false}
                    className="lg-widget__avatar"
                    src={logoSrc}
                  />
                </div>
                <div className="lg-widget__agent-meta">
                  <h1>{title}</h1>
                  {subtitle ? (
                    <span className="lg-widget__agent-sub">{subtitle}</span>
                  ) : null}
                </div>
              </div>
              <span
                id="agent-chat-panel-aria"
                aria-live="polite"
                className="lg-widget__sr-only"
              >
                {title}
              </span>
            </div>
          </div>
        ) : null}

        <div data-testid="chat-view" className="lg-widget__chat-view">
          <div
            id="message-list"
            data-testid="message-list"
            className="lg-widget__message-list"
            ref={listRef}
          >
            <div
              role="grid"
              aria-live="polite"
              aria-relevant="additions"
              tabIndex={-1}
            >
              {messages.map((m) =>
                m.role === "assistant" ? (
                  <div
                    key={m.id}
                    data-testid="message-group-null"
                    className="lg-widget__message-group"
                  >
                    <div className="lg-widget__msg-avatar-col">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        alt={title}
                        draggable={false}
                        className="lg-widget__msg-avatar"
                        src={logoSrc}
                      />
                    </div>
                    <div className="lg-widget__msg-col">
                      <div role="row">
                        <div
                          data-testid="message-item"
                          className="lg-widget__message-item"
                        >
                          <div
                            role="gridcell"
                            className="lg-widget__bubble"
                            tabIndex={0}
                            dir={dir}
                            lang={locale}
                          >
                            {m.content}
                            {m.requestProgress ? (
                              <RequestProgressChart
                                progress={m.requestProgress}
                                dir={dir}
                              />
                            ) : null}
                            {m.workflow ? (
                              <WorkflowChart workflow={m.workflow} dir={dir} />
                            ) : null}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div
                    key={m.id}
                    data-testid="message-group-null"
                    className="lg-widget__message-group lg-widget__message-group--visitor"
                  >
                    <div className="lg-widget__msg-col lg-widget__msg-col--visitor">
                      <div role="row">
                        <div
                          data-testid="message-item"
                          className="lg-widget__message-item"
                        >
                          <div
                            role="gridcell"
                            className="lg-widget__bubble lg-widget__bubble--visitor"
                            tabIndex={0}
                            dir={dir}
                            lang={locale}
                          >
                            {m.content}
                          </div>
                          <div
                            className="lg-widget__read"
                            dir={dir}
                            lang={locale}
                          >
                            {readLabel}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                ),
              )}
              {busy ? (
                <div
                  data-testid="message-group-status"
                  className="lg-widget__message-group lg-widget__status-group"
                  aria-live="polite"
                >
                  <div className="lg-widget__msg-avatar-col">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      alt={title}
                      draggable={false}
                      className="lg-widget__msg-avatar"
                      src={logoSrc}
                    />
                  </div>
                  <div className="lg-widget__msg-col">
                    <div
                      className={`lg-widget__status lg-widget__status--${statusPhase}`}
                      data-testid="assistant-status"
                    >
                      <span className="lg-widget__status-label">
                        {statusPhase === "searching"
                          ? searchingLabel
                          : statusPhase === "thinking"
                            ? thinkingLabel
                            : typingLabel}
                      </span>
                      <span className="lg-widget__status-dots" aria-hidden="true">
                        <i />
                        <i />
                        <i />
                      </span>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          {quickReplies?.length ? (
            <div className="lg-widget__quick-wrap">
              <div
                data-testid="quick-replies"
                className="lg-widget__quick-replies"
                role="group"
              >
                {quickReplies.map((q) => (
                  <button
                    key={q}
                    type="button"
                    className="lg-widget__quick-reply"
                    disabled={busy}
                    onClick={() => submit(q)}
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {error ? (
            <p className="lg-widget__error" role="alert">
              {error}
            </p>
          ) : null}

          {collectForm?.enabled ? (
            <CollectVisitorForm
              dir={dir}
              completed={collectForm.completed}
              initial={collectForm.visitor}
              onSubmit={collectForm.onSubmit}
            />
          ) : null}

          <div className="lg-widget__composer-wrap">
            <form className="lg-widget__composer" onSubmit={onSubmit}>
              <textarea
                ref={inputRef}
                data-testid="message-input"
                aria-label={placeholder}
                data-enable-grammarly="false"
                enterKeyHint="send"
                dir={dir}
                id="chat-widget-text-input"
                className="lg-widget__input"
                placeholder={placeholder}
                rows={1}
                value={input}
                disabled={busy}
                onChange={(e) => onInputChange(e.target.value)}
                onKeyDown={onKeyDown}
                style={{ height: "45px" }}
              />
              <div className="lg-widget__send-wrap">
                {showMic ? (
                  <button
                    type="button"
                    data-testid="voice-input"
                    className={`lg-widget__mic${listening ? " is-listening" : ""}`}
                    aria-label={listening ? micStopLabel : micLabel}
                    aria-pressed={listening}
                    disabled={busy}
                    onClick={toggleVoice}
                  >
                    <svg viewBox="0 0 24 24" fill="none" width="18" height="18" aria-hidden="true">
                      <path
                        d="M12 14a3 3 0 0 0 3-3V6a3 3 0 1 0-6 0v5a3 3 0 0 0 3 3Z"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <path
                        d="M19 11a7 7 0 0 1-14 0M12 18v3"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </button>
                ) : null}
                <button
                  data-testid="send-message"
                  aria-label={sendLabel}
                  className={`lg-widget__send${
                    input.trim() && !busy ? " lg-widget__send--ready" : ""
                  }`}
                  disabled={busy || !input.trim()}
                  type="submit"
                >
                  <svg
                    viewBox="0 0 32 32"
                    aria-hidden="true"
                    width="20"
                    height="20"
                  >
                    <path
                      d="M16.7071068,8.29289322 L22.7071068,14.2928932 C23.0976311,14.6834175 23.0976311,15.3165825 22.7071068,15.7071068 C22.3466228,16.0675907 21.7793918,16.0953203 21.3871006,15.7902954 L21.2928932,15.7071068 L17,11.414 L17,24 C17,24.5128358 16.6139598,24.9355072 16.1166211,24.9932723 L16,25 C15.4871642,25 15.0644928,24.6139598 15.0067277,24.1166211 L15,24 L15,11.414 L10.7071068,15.7071068 C10.3466228,16.0675907 9.77939176,16.0953203 9.38710056,15.7902954 L9.29289322,15.7071068 C8.93240926,15.3466228 8.90467972,14.7793918 9.20970461,14.3871006 L9.29289322,14.2928932 L15.2928932,8.29289322 C15.6533772,7.93240926 16.2206082,7.90467972 16.6128994,8.20970461 L16.7071068,8.29289322 Z"
                      fill="currentColor"
                    />
                  </svg>
                </button>
              </div>
            </form>
            {footer}
          </div>
        </div>
      </div>
    </div>
  );
}
