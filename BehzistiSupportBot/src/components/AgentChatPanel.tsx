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
  onresult:
    | ((event: {
        resultIndex: number;
        results: ArrayLike<{
          isFinal?: boolean;
          0?: { transcript: string };
          length: number;
        }>;
      }) => void)
    | null;
  onerror: ((event?: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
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
  onSend: (text: string, meta?: { model?: string }) => void;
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
  /** Show model / attach / skills tools in composer */
  showComposerTools?: boolean;
  selectedModel?: string;
  onModelChange?: (model: string) => void;
  modelOptions?: string[];
  /** Fired when any skill is toggled from the + menu */
  onSkillToggle?: (skill: { id: string; key: string; enabled: boolean }) => void;
  /** @deprecated use onSkillToggle */
  onCollectToggle?: (enabled: boolean) => void;
  collectSkillEnabled?: boolean;
  onAttachFiles?: (files: File[]) => void;
};

type SkillListItem = {
  id: string;
  key: string;
  enabled: boolean;
  title: string;
};

type ComposerIconPrefs = {
  attach: boolean;
  model: boolean;
  mic: boolean;
};

const ICON_PREFS_KEY = "behzisti-chat-composer-icons";
const DEFAULT_ICON_PREFS: ComposerIconPrefs = {
  attach: true,
  model: true,
  mic: true,
};

function loadIconPrefs(): ComposerIconPrefs {
  if (typeof window === "undefined") return DEFAULT_ICON_PREFS;
  try {
    const raw = window.localStorage.getItem(ICON_PREFS_KEY);
    if (!raw) return DEFAULT_ICON_PREFS;
    const parsed = JSON.parse(raw) as Partial<ComposerIconPrefs>;
    return {
      attach: parsed.attach !== false,
      model: parsed.model !== false,
      mic: parsed.mic !== false,
    };
  } catch {
    return DEFAULT_ICON_PREFS;
  }
}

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
  showComposerTools = true,
  selectedModel: selectedModelProp,
  onModelChange,
  modelOptions,
  onSkillToggle,
  onCollectToggle,
  collectSkillEnabled,
  onAttachFiles,
}: Props) {
  const { locale, dir: localeDir, t } = useLocale();
  const dir = dirProp ?? localeDir;
  const fa = locale === "fa";
  const [internalModel, setInternalModel] = useState("auto");
  const selectedModel = selectedModelProp ?? internalModel;
  const setSelectedModel = onModelChange ?? setInternalModel;
  const [skills, setSkills] = useState<SkillListItem[]>([]);
  const [skillsBusyId, setSkillsBusyId] = useState<string | null>(null);
  const [iconPrefs, setIconPrefs] = useState<ComposerIconPrefs>(DEFAULT_ICON_PREFS);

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
  const fileRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const baseBeforeVoiceRef = useRef("");
  const finalVoiceRef = useRef("");
  const wantListenRef = useRef(false);
  const [listening, setListening] = useState(false);
  const [plusOpen, setPlusOpen] = useState(false);
  const [models, setModels] = useState<string[]>(modelOptions ?? ["auto"]);
  const [statusPhase, setStatusPhase] = useState<
    "searching" | "thinking" | "typing"
  >("searching");

  useEffect(() => {
    setIconPrefs(loadIconPrefs());
  }, []);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, busy, statusPhase]);

  useEffect(() => {
    if (!showComposerTools) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(
          `/api/skills?locale=${encodeURIComponent(locale || "fa")}`,
          { cache: "no-store" },
        );
        const data = (await res.json()) as { skills?: SkillListItem[] };
        if (!cancelled && Array.isArray(data.skills)) {
          setSkills(
            data.skills.map((s) => ({
              id: s.id,
              key: s.key,
              enabled: !!s.enabled,
              title: s.title,
            })),
          );
        }
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [locale, showComposerTools]);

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
      wantListenRef.current = false;
      try {
        recognitionRef.current?.stop();
      } catch {
        /* ignore */
      }
      recognitionRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (modelOptions?.length) {
      setModels(modelOptions);
      return;
    }
    if (!showComposerTools) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/ai/models", { cache: "no-store" });
        const data = (await res.json()) as { models?: string[] };
        if (!cancelled && Array.isArray(data.models) && data.models.length) {
          setModels(data.models);
        }
      } catch {
        /* keep auto */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [modelOptions, showComposerTools]);

  useEffect(() => {
    if (!plusOpen) return;
    function onDoc(e: MouseEvent) {
      const t = e.target as HTMLElement | null;
      if (t?.closest?.("[data-plus-menu]")) return;
      setPlusOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [plusOpen]);

  function submit(text: string) {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    if (listening) stopVoice();
    onSend(trimmed, { model: selectedModel });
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

  function applyVoiceText(finalPart: string, interimPart: string) {
    const base = baseBeforeVoiceRef.current;
    const joined = [base, finalPart, interimPart]
      .map((s) => s.trim())
      .filter(Boolean)
      .join(" ");
    onInputChange(joined);
  }

  function stopVoice() {
    wantListenRef.current = false;
    try {
      recognitionRef.current?.stop();
    } catch {
      /* ignore */
    }
    recognitionRef.current = null;
    setListening(false);
  }

  function toggleVoice() {
    const Ctor = getSpeechRecognition();
    if (!Ctor) {
      onInputChange(
        input ||
          (fa
            ? "مرورگر شما از ورودی صوتی پشتیبانی نمی‌کند. در Chrome یا Edge امتحان کنید."
            : "Voice input is not supported in this browser. Try Chrome or Edge."),
      );
      return;
    }
    if (listening) {
      stopVoice();
      return;
    }

    baseBeforeVoiceRef.current = input.trim();
    finalVoiceRef.current = "";
    wantListenRef.current = true;

    const recognition = new Ctor();
    recognition.lang = fa ? "fa-IR" : "en-US";
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onresult = (event) => {
      let interim = "";
      let finals = finalVoiceRef.current;
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const row = event.results[i];
        const piece = row?.[0]?.transcript || "";
        if (row?.isFinal) {
          finals = `${finals} ${piece}`.trim();
        } else {
          interim = `${interim} ${piece}`.trim();
        }
      }
      finalVoiceRef.current = finals;
      applyVoiceText(finals, interim);
    };
    recognition.onerror = () => {
      if (!wantListenRef.current) {
        setListening(false);
        recognitionRef.current = null;
      }
    };
    recognition.onend = () => {
      if (wantListenRef.current) {
        try {
          recognition.start();
          return;
        } catch {
          /* fall through */
        }
      }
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
      wantListenRef.current = false;
    }
  }

  async function handleFiles(fileList: FileList | null) {
    if (!fileList?.length) return;
    const files = Array.from(fileList);
    if (onAttachFiles) {
      onAttachFiles(files);
      return;
    }
    const parts: string[] = [];
    for (const file of files.slice(0, 3)) {
      const isText =
        file.type.startsWith("text/") ||
        /\.(txt|md|csv|json|log|fa|en)$/i.test(file.name);
      if (isText && file.size < 200_000) {
        try {
          const text = await file.text();
          parts.push(
            fa
              ? `[پیوست: ${file.name}]\n${text.trim().slice(0, 8000)}`
              : `[Attachment: ${file.name}]\n${text.trim().slice(0, 8000)}`,
          );
        } catch {
          parts.push(fa ? `[پیوست: ${file.name}]` : `[Attachment: ${file.name}]`);
        }
      } else {
        parts.push(fa ? `[پیوست: ${file.name}]` : `[Attachment: ${file.name}]`);
      }
    }
    const chunk = parts.join("\n\n");
    onInputChange(input ? `${input}\n\n${chunk}` : chunk);
  }

  function setIconPref(key: keyof ComposerIconPrefs, value: boolean) {
    setIconPrefs((prev) => {
      const next = { ...prev, [key]: value };
      try {
        window.localStorage.setItem(ICON_PREFS_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  }

  async function toggleSkill(skill: SkillListItem, enabled: boolean) {
    setSkillsBusyId(skill.id);
    setSkills((prev) =>
      prev.map((s) => (s.id === skill.id ? { ...s, enabled } : s)),
    );
    try {
      const res = await fetch("/api/skills", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "toggle", id: skill.id, enabled }),
      });
      if (!res.ok) throw new Error("toggle failed");
      const data = (await res.json()) as { skill?: { enabled?: boolean } };
      const nextEnabled = Boolean(data.skill?.enabled ?? enabled);
      setSkills((prev) =>
        prev.map((s) =>
          s.id === skill.id ? { ...s, enabled: nextEnabled } : s,
        ),
      );
      onSkillToggle?.({ id: skill.id, key: skill.key, enabled: nextEnabled });
      if (skill.key === "collect" && !onSkillToggle) onCollectToggle?.(nextEnabled);
    } catch {
      setSkills((prev) =>
        prev.map((s) => (s.id === skill.id ? { ...s, enabled: !enabled } : s)),
      );
    } finally {
      setSkillsBusyId(null);
    }
  }

  const collectFromSkills = skills.find((s) => s.key === "collect");
  const showCollectForm =
    (typeof collectSkillEnabled === "boolean"
      ? collectSkillEnabled
      : collectFromSkills
        ? collectFromSkills.enabled
        : Boolean(collectForm?.enabled)) && Boolean(collectForm);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    // Keep collect / taxonomy form reachable inside the scrollable chat body.
    el.scrollTop = el.scrollHeight;
  }, [showCollectForm, collectForm?.completed, messages.length]);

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
              {showCollectForm && collectForm ? (
                <div className="lg-widget__collect-in-list">
                  <CollectVisitorForm
                    dir={dir}
                    completed={collectForm.completed}
                    initial={collectForm.visitor}
                    onSubmit={collectForm.onSubmit}
                  />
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

          <div className="lg-widget__composer-wrap">
            {listening ? (
              <span className="lg-widget__listening-hint" aria-live="polite">
                {fa ? "در حال شنیدن… متن نوشته می‌شود" : "Listening… writing what it hears"}
              </span>
            ) : null}
            <form className="lg-widget__composer" onSubmit={onSubmit}>
              {showComposerTools && iconPrefs.attach ? (
                <button
                  type="button"
                  className="lg-widget__attach"
                  aria-label={fa ? "پیوست فایل" : "Attach file"}
                  disabled={busy}
                  onClick={() => fileRef.current?.click()}
                >
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
                    <path
                      d="M21.44 11.05l-8.49 8.49a5.5 5.5 0 01-7.78-7.78l8.49-8.49a3.5 3.5 0 014.95 4.95l-8.5 8.49a1.5 1.5 0 01-2.12-2.12l7.78-7.78"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>
              ) : null}
              <input
                ref={fileRef}
                type="file"
                multiple
                hidden
                accept=".txt,.md,.csv,.json,.log,.pdf,.png,.jpg,.jpeg,.webp"
                onChange={(e) => {
                  void handleFiles(e.target.files);
                  e.target.value = "";
                }}
              />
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
                {showComposerTools && iconPrefs.model ? (
                  <label className="lg-widget__model">
                    <span className="lg-widget__sr-only">
                      {fa ? "مدل" : "Model"}
                    </span>
                    <select
                      value={selectedModel}
                      disabled={busy}
                      aria-label={fa ? "انتخاب مدل" : "Select model"}
                      onChange={(e) => setSelectedModel(e.target.value)}
                    >
                      {(models.includes("auto") ? models : ["auto", ...models]).map(
                        (m) => (
                          <option key={m} value={m}>
                            {m === "auto" ? (fa ? "خودکار" : "Auto") : m}
                          </option>
                        ),
                      )}
                    </select>
                  </label>
                ) : null}
                {showMic && iconPrefs.mic ? (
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
                {showComposerTools ? (
                  <div className="lg-widget__plus-wrap" data-plus-menu>
                    <button
                      type="button"
                      className={`lg-widget__plus lg-widget__send${
                        plusOpen ? " lg-widget__send--ready is-open" : ""
                      }`}
                      aria-label={fa ? "مهارت‌ها" : "Skills"}
                      aria-expanded={plusOpen}
                      disabled={busy}
                      onClick={() => setPlusOpen((v) => !v)}
                    >
                      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
                        <path
                          d="M12 5v14M5 12h14"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                        />
                      </svg>
                    </button>
                    {plusOpen ? (
                      <div className="lg-widget__plus-menu" role="menu">
                        <div className="lg-widget__plus-section">
                          {fa ? "مهارت‌ها" : "Skills"}
                        </div>
                        {skills.length === 0 ? (
                          <p className="lg-widget__plus-empty">
                            {fa ? "مهارتی یافت نشد." : "No skills found."}
                          </p>
                        ) : (
                          skills.map((skill) => (
                            <label
                              key={skill.id}
                              className="lg-widget__skill-row"
                              role="menuitemcheckbox"
                              aria-checked={skill.enabled}
                            >
                              <span className="lg-widget__skill-title" title={skill.title}>
                                {skill.title}
                              </span>
                              <span className="lg-widget__skill-switch">
                                <input
                                  type="checkbox"
                                  checked={skill.enabled}
                                  disabled={busy || skillsBusyId === skill.id}
                                  onChange={(e) =>
                                    void toggleSkill(skill, e.target.checked)
                                  }
                                />
                                <span
                                  className={`lg-widget__skill-track${
                                    skill.enabled ? " is-on" : ""
                                  }`}
                                />
                              </span>
                            </label>
                          ))
                        )}
                        <div className="lg-widget__plus-section">
                          {fa ? "آیکون‌های کادر گفتگو" : "Chat box icons"}
                        </div>
                        {(
                          [
                            ["attach", fa ? "پیوست" : "Attach"],
                            ["model", fa ? "مدل (Auto)" : "Model (Auto)"],
                            ["mic", fa ? "میکروفون" : "Microphone"],
                          ] as Array<[keyof ComposerIconPrefs, string]>
                        ).map(([key, label]) => (
                          <label
                            key={key}
                            className="lg-widget__skill-row"
                            role="menuitemcheckbox"
                            aria-checked={iconPrefs[key]}
                          >
                            <span className="lg-widget__skill-title">{label}</span>
                            <span className="lg-widget__skill-switch">
                              <input
                                type="checkbox"
                                checked={iconPrefs[key]}
                                onChange={(e) => setIconPref(key, e.target.checked)}
                              />
                              <span
                                className={`lg-widget__skill-track${
                                  iconPrefs[key] ? " is-on" : ""
                                }`}
                              />
                            </span>
                          </label>
                        ))}
                        <a
                          className="lg-widget__plus-item"
                          href="/skills"
                          onClick={() => setPlusOpen(false)}
                        >
                          <span>{fa ? "صفحه مهارت‌ها" : "Skills page"}</span>
                        </a>
                      </div>
                    ) : null}
                  </div>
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
