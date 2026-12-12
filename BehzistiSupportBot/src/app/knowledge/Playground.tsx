"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useLocale } from "@/lib/i18n/locale";
import type { AgentTrace } from "@/lib/agent-trace";
import {
  assessAnswerGap,
  type AnswerGap,
  type IcfFaqItem,
} from "@/lib/icf-faq-core";
// UploadFaqItem is compatible with IcfFaqItem (+ uploadTitle)
import { AgentChatPanel } from "@/components/AgentChatPanel";
import "./how-it-works.css";
import "./playground.css";

type PlayMsg = {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources?: Array<{ id: string; title: string; source: string; score: number }>;
  provider?: string | null;
  confidence?: number;
  workflow?: import("@/lib/workflows").WorkflowChart | null;
  requestProgress?: import("@/lib/didban/cookie-workflow").RequestProgress | null;
  trace?: AgentTrace | null;
};

type SuggestedQ = {
  id: string;
  title: string;
  question: string;
  /** Source badge: didban | icf | faq | upload | general */
  sourceTag?: string;
  sourceLabel?: string;
};

type QualityGapRow = {
  id: string;
  question: string;
  expectedAnswer: string;
  modelAnswer: string;
  gap: AnswerGap;
  provider?: string | null;
  confidence?: number;
};

type ScenarioTab = "suggested" | "icf" | "gaps";

export function Playground() {
  const { t, locale } = useLocale();
  const [tab, setTab] = useState<ScenarioTab>("icf");
  const [suggestions, setSuggestions] = useState<SuggestedQ[]>([]);
  const [icfFaqs, setIcfFaqs] = useState<IcfFaqItem[]>([]);
  const [suggestionsLoading, setSuggestionsLoading] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(true);
  const [detailsOpen, setDetailsOpen] = useState(true);
  const [messages, setMessages] = useState<PlayMsg[]>([
    { id: "welcome", role: "assistant", content: "" },
  ]);
  const [input, setInput] = useState("");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastAssistant, setLastAssistant] = useState<PlayMsg | null>(null);
  const [lastTrace, setLastTrace] = useState<AgentTrace | null>(null);
  const [pendingIcf, setPendingIcf] = useState<IcfFaqItem | null>(null);
  const [lastGap, setLastGap] = useState<QualityGapRow | null>(null);
  const [gapHistory, setGapHistory] = useState<QualityGapRow[]>([]);
  const [collectEnabled, setCollectEnabled] = useState(false);
  const [selectedModel, setSelectedModel] = useState("auto");
  const [selectedHistoryId, setSelectedHistoryId] = useState<string | null>(null);
  const [detailsTab, setDetailsTab] = useState<"details" | "history">("history");
  const [visitor, setVisitor] = useState<{ name: string; contact: string } | null>(
    null,
  );
  const fa = locale === "fa";
  const historyMessages = messages.filter(
    (m) => m.id !== "welcome" && m.content.trim().length > 0,
  );
  const selectedHistory =
    historyMessages.find((m) => m.id === selectedHistoryId) ||
    lastAssistant ||
    historyMessages[historyMessages.length - 1] ||
    null;
  const selectedTrace =
    selectedHistory?.trace ||
    (selectedHistory?.id === lastAssistant?.id ? lastTrace : null) ||
    null;
  const selectedGap =
    selectedHistory?.id === lastAssistant?.id ? lastGap : null;

  function sourceBadgeForId(
    id: string,
    corpus?: string,
    uploadTitle?: string,
  ): { tag: string; label: string } {
    if (corpus === "didban" || id.startsWith("didban-")) {
      return { tag: "didban", label: fa ? "دیده‌بان" : "Didban" };
    }
    if (id.startsWith("ICF") || id.startsWith("icf-")) {
      return { tag: "icf", label: "ICF" };
    }
    if (uploadTitle) {
      return {
        tag: "upload",
        label: uploadTitle.length > 28 ? `${uploadTitle.slice(0, 28)}…` : uploadTitle,
      };
    }
    return { tag: "faq", label: fa ? "دانشنامه" : "FAQ" };
  }

  useEffect(() => {
    void (async () => {
      setSuggestionsLoading(true);
      try {
        const [kn, ol, icf, skills] = await Promise.all([
          fetch("/api/knowledge?appId=behzisti-portal&source=faq&limit=8").then((r) =>
            r.json(),
          ),
          fetch("/api/ollama").then((r) => r.json()),
          fetch(
            `/api/knowledge/upload-faq?limit=32&locale=${encodeURIComponent(locale || "fa")}`,
          ).then((r) => r.json()),
          fetch(`/api/skills?locale=${encodeURIComponent(locale || "fa")}`, {
            cache: "no-store",
          }).then((r) => r.json()),
        ]);
        const skillList = Array.isArray(skills.skills) ? skills.skills : [];
        const collect = skillList.find(
          (s: { key?: string }) => s.key === "collect",
        ) as { id?: string; enabled?: boolean } | undefined;
        setCollectEnabled(Boolean(collect?.enabled));
        const faqs = (kn.faqs ?? []) as Array<
          SuggestedQ & { corpus?: string; id: string }
        >;
        setSuggestions(
          faqs.map((f) => {
            const badge = sourceBadgeForId(f.id, f.corpus);
            return {
              id: f.id,
              title: f.title,
              question: f.question || f.title,
              sourceTag: badge.tag,
              sourceLabel: badge.label,
            };
          }),
        );
        setIcfFaqs((icf.faqs ?? []) as IcfFaqItem[]);
        setNeedsSetup(!(ol.ready || (icf.count ?? 0) > 0 || (kn.count ?? 0) > 0));
      } catch {
        setSuggestions([]);
        setIcfFaqs([]);
        setNeedsSetup(true);
      } finally {
        setSuggestionsLoading(false);
      }
    })();
  }, [locale, fa]);

  useEffect(() => {
    setMessages((prev) => {
      if (prev.length === 1 && prev[0].id === "welcome") {
        return [{ id: "welcome", role: "assistant", content: t.playground.welcome }];
      }
      return prev;
    });
  }, [locale, t.playground.welcome]);

  function resetChat() {
    setMessages([{ id: "welcome", role: "assistant", content: t.playground.welcome }]);
    setVisitor(null);
    setSessionId(null);
    setLastAssistant(null);
    setLastTrace(null);
    setPendingIcf(null);
    setLastGap(null);
    setSelectedHistoryId(null);
    setError(null);
    setInput("");
  }

  function gapLabel(summary: AnswerGap["summary"]) {
    if (summary === "strong") return t.playground.gapStrong;
    if (summary === "partial") return t.playground.gapPartial;
    return t.playground.gapWeak;
  }

  async function sendMessage(text: string, icf?: IcfFaqItem | null) {
    const trimmed = text.trim();
    if (!trimmed || busy) return;

    setInput("");
    setError(null);
    setBusy(true);
    setPendingIcf(icf ?? null);
    const userId = `u-${Date.now()}`;
    setMessages((prev) => [...prev, { id: userId, role: "user", content: trimmed }]);
    setSelectedHistoryId(userId);
    if (!detailsOpen) setDetailsOpen(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-App-Id": "behzisti-portal",
        },
        body: JSON.stringify({
          message: trimmed,
          sessionId,
          appId: "behzisti-portal",
          userLabel: visitor?.name || "Playground",
          locale: locale || "fa",
          model: selectedModel,
          ...(visitor
            ? { visitor: { name: visitor.name, contact: visitor.contact } }
            : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Chat request failed");

      setSessionId(data.sessionId ?? null);
      let answerText = String(data.message?.content || "").trim();
      // Client-side echo guard (server also guards): never show the question as the answer
      const norm = (s: string) =>
        s
          .replace(/[ي]/g, "ی")
          .replace(/[ك]/g, "ک")
          .replace(/\s+/g, " ")
          .trim();
      if (answerText && norm(answerText) === norm(trimmed)) {
        answerText = fa
          ? "پاسخ معتبری جدا از متن سؤال دریافت نشد. لطفاً دوباره بپرسید یا به کارشناس وصل شوید."
          : "Got an invalid echo of your question. Please retry or ask for a live agent.";
      }
      if (!answerText) {
        answerText = fa
          ? "پاسخی از سرور دریافت نشد. دوباره تلاش کنید."
          : "No answer received from the server. Please try again.";
      }
      const trace = (data.trace as AgentTrace | undefined) || null;
      const assistant: PlayMsg = {
        id: data.message?.id || `a-${Date.now()}`,
        role: "assistant",
        content: answerText,
        sources: data.message?.sources,
        provider: data.provider ?? null,
        confidence: data.message?.confidence,
        workflow: data.message?.workflow || data.workflow || null,
        requestProgress:
          data.message?.requestProgress || data.requestProgress || null,
        trace,
      };
      setMessages((prev) => [...prev, assistant]);
      setLastAssistant(assistant);
      setLastTrace(trace);
      setSelectedHistoryId(assistant.id);
      setDetailsTab("history");

      if (icf) {
        const gap = assessAnswerGap(
          icf.expectedAnswer,
          assistant.content,
          icf.code,
          icf.title,
        );
        const row: QualityGapRow = {
          id: `${icf.id}-${Date.now()}`,
          question: trimmed,
          expectedAnswer: icf.expectedAnswer,
          modelAnswer: assistant.content,
          gap,
          provider: assistant.provider,
          confidence: assistant.confidence,
        };
        setLastGap(row);
        setGapHistory((prev) => [row, ...prev].slice(0, 20));
        setTab("gaps");
      } else {
        setLastGap(null);
      }

      if (!detailsOpen) setDetailsOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed");
    } finally {
      setBusy(false);
      setPendingIcf(null);
    }
  }

  return (
    <div className="pg">
      <header className="pg-content-header">
        <h5 className="pg-content-header__title">{t.playground.title}</h5>
        <div className="pg-content-header__right">
          <div
            className={`pg-tag pg-tag--lg${needsSetup ? " pg-tag--warning" : " pg-tag--positive"}`}
          >
            <span className="pg-tag__icon" aria-hidden="true">
              {needsSetup ? <AlertIcon /> : <CheckIcon />}
            </span>
            <span className="pg-tag__label">
              {needsSetup ? t.playground.needsSetup : t.playground.ready}
            </span>
          </div>
        </div>
      </header>

      <div className="pg-layout">
        <section className="pg-scenarios" aria-label={t.playground.chooseScenario}>
          <div className="pg-scenarios__heading">
            <h2 className="pg-scenarios__title">{t.playground.chooseScenario}</h2>
            <p className="pg-scenarios__desc">{t.playground.chooseScenarioDesc}</p>
          </div>

          <div className="pg-scenarios__tabs">
            <fieldset className="pg-segmented">
              <button
                type="button"
                className={`pg-segmented__btn${tab === "icf" ? " is-active" : ""}`}
                aria-pressed={tab === "icf"}
                onClick={() => setTab("icf")}
              >
                {t.playground.icfFaq}
              </button>
              <button
                type="button"
                className={`pg-segmented__btn${tab === "suggested" ? " is-active" : ""}`}
                aria-pressed={tab === "suggested"}
                onClick={() => setTab("suggested")}
              >
                {t.playground.suggested}
              </button>
              <button
                type="button"
                className={`pg-segmented__btn${tab === "gaps" ? " is-active" : ""}`}
                aria-pressed={tab === "gaps"}
                onClick={() => setTab("gaps")}
              >
                {t.playground.knowledgeGaps}
                {gapHistory.length ? ` (${gapHistory.length})` : ""}
              </button>
            </fieldset>
          </div>

          <div className="pg-scenarios__content">
            {suggestionsLoading ? (
              <p className="pg-muted">{t.playground.loadingSuggestions}</p>
            ) : tab === "icf" ? (
              icfFaqs.length === 0 ? (
                <div className="pg-empty">
                  <div className="pg-empty__icon">
                    <ChatBubbleIcon />
                  </div>
                  <h4 className="pg-empty__title">{t.playground.noIcfTitle}</h4>
                  <span className="pg-empty__desc">{t.playground.noIcfDesc}</span>
                </div>
              ) : (
                <>
                  <ul className="pg-suggest-list">
                    {icfFaqs.map((s) => {
                      const uploadTitle =
                        (s as IcfFaqItem & { uploadTitle?: string }).uploadTitle ||
                        "";
                      const badge = sourceBadgeForId(s.id, undefined, uploadTitle);
                      const head = s.code
                        ? `${s.code.toUpperCase()} · ${s.title}`
                        : s.title;
                      return (
                        <li key={s.id}>
                          <button
                            type="button"
                            className="pg-suggest-card"
                            disabled={busy}
                            onClick={() => void sendMessage(s.question, s)}
                          >
                            <span className="pg-suggest-card__title">{head}</span>
                            <span
                              className={`pg-source-tag pg-source-tag--${badge.tag}`}
                            >
                              {badge.label}
                            </span>
                            <span className="pg-suggest-card__q">{s.question}</span>
                            <span className="pg-suggest-card__expected">
                              {t.playground.expectedAnswer}: {s.expectedAnswer}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )
            ) : tab === "suggested" ? (
              suggestions.length === 0 ? (
                <div className="pg-empty">
                  <div className="pg-empty__icon">
                    <ChatBubbleIcon />
                  </div>
                  <h4 className="pg-empty__title">{t.playground.noSuggestedTitle}</h4>
                  <span className="pg-empty__desc">{t.playground.noSuggestedDesc}</span>
                </div>
              ) : (
                  <ul className="pg-suggest-list">
                  {suggestions.map((s) => (
                    <li key={s.id}>
                      <button
                        type="button"
                        className="pg-suggest-card"
                        disabled={busy}
                        onClick={() => void sendMessage(s.question)}
                      >
                        <span className="pg-suggest-card__title">{s.title}</span>
                        {s.sourceLabel ? (
                          <span
                            className={`pg-source-tag pg-source-tag--${s.sourceTag || "faq"}`}
                          >
                            {s.sourceLabel}
                          </span>
                        ) : null}
                        <span className="pg-suggest-card__q">{s.question}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )
            ) : gapHistory.length === 0 ? (
              <div className="pg-empty">
                <div className="pg-empty__icon">
                  <AlertIcon size={40} />
                </div>
                <h4 className="pg-empty__title">{t.playground.noGapsTitle}</h4>
                <span className="pg-empty__desc">{t.playground.noGapsDesc}</span>
              </div>
            ) : (
              <ul className="pg-gap-list">
                {gapHistory.map((g) => (
                  <li key={g.id} className={`pg-gap-card pg-gap-card--${g.gap.summary}`}>
                    <div className="pg-gap-card__head">
                      <strong>{gapLabel(g.gap.summary)}</strong>
                      <span>
                        {t.playground.overlapScore}: {(g.gap.overlap * 100).toFixed(0)}%
                      </span>
                    </div>
                    <p className="pg-gap-card__q">{g.question}</p>
                    <div className="pg-gap-card__col">
                      <span className="pg-gap-card__label">{t.playground.expectedAnswer}</span>
                      <p>{g.expectedAnswer}</p>
                    </div>
                    <div className="pg-gap-card__col">
                      <span className="pg-gap-card__label">{t.playground.modelAnswer}</span>
                      <p>{g.modelAnswer}</p>
                    </div>
                    {g.gap.missingTokens.length ? (
                      <p className="pg-gap-card__missing">
                        {t.playground.missingTerms}: {g.gap.missingTokens.join(" · ")}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <div className="pg-chat">
          <section className="pg-chat__preview" aria-label={t.playground.title}>
            <AgentChatPanel
              className="pg-agent-chat"
              messages={messages}
              input={input}
              onInputChange={setInput}
              onSend={(text) => void sendMessage(text)}
              busy={busy}
              error={error}
              selectedModel={selectedModel}
              onModelChange={setSelectedModel}
              collectSkillEnabled={collectEnabled}
              onSkillToggle={(skill) => {
                if (skill.key === "collect") {
                  setCollectEnabled(skill.enabled);
                  if (!skill.enabled) setVisitor(null);
                }
              }}
              collectForm={{
                enabled: collectEnabled,
                completed: Boolean(visitor),
                visitor: visitor || undefined,
                onSubmit: (info) => setVisitor(info),
              }}
            />
            <button
              type="button"
              className="pg-reset"
              aria-label={t.playground.resetChat}
              onClick={resetChat}
            >
              <ResetIcon />
            </button>
          </section>
        </div>

        {detailsOpen ? (
          <aside className="pg-details" aria-label={t.playground.details} role="region">
            <div className="pg-details__panel">
              <header className="pg-content-header pg-details__header">
                <h5 className="pg-content-header__title">{t.playground.details}</h5>
                <button
                  type="button"
                  className="pg-icon-btn"
                  aria-label={t.playground.collapseDetails}
                  onClick={() => setDetailsOpen(false)}
                >
                  <CollapseIcon />
                </button>
              </header>

              <div className="pg-details__tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={detailsTab === "history"}
                  className={`pg-details__tab${detailsTab === "history" ? " is-active" : ""}`}
                  onClick={() => setDetailsTab("history")}
                >
                  {t.playground.historyTab}
                  {historyMessages.length ? ` (${historyMessages.length})` : ""}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={detailsTab === "details"}
                  className={`pg-details__tab${detailsTab === "details" ? " is-active" : ""}`}
                  onClick={() => setDetailsTab("details")}
                >
                  {t.playground.detailsTab}
                </button>
              </div>

              <section className="pg-details__body" aria-label={t.playground.details}>
                {detailsTab === "history" ? (
                  historyMessages.length === 0 ? (
                    <div className="pg-empty">
                      <div className="pg-empty__icon">
                        <InfoIcon />
                      </div>
                      <h4 className="pg-empty__title">
                        {t.playground.noHistoryTitle}
                      </h4>
                      <span className="pg-empty__desc">
                        {t.playground.noHistoryDesc}
                      </span>
                    </div>
                  ) : (
                    <div className="pg-history">
                      <ul className="pg-history__list">
                        {historyMessages.map((m) => {
                          const preview =
                            m.content.length > 90
                              ? `${m.content.slice(0, 90)}…`
                              : m.content;
                          const active = selectedHistory?.id === m.id;
                          return (
                            <li key={m.id}>
                              <button
                                type="button"
                                className={`pg-history__item${active ? " is-active" : ""}${
                                  m.role === "user" ? " pg-history__item--user" : ""
                                }`}
                                onClick={() => {
                                  setSelectedHistoryId(m.id);
                                  setDetailsTab("details");
                                }}
                              >
                                <span className="pg-history__role">
                                  {m.role === "user"
                                    ? t.playground.historyYou
                                    : t.playground.historyAssistant}
                                </span>
                                <span className="pg-history__preview">{preview}</span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )
                ) : !selectedHistory && !pendingIcf ? (
                  <div className="pg-empty">
                    <div className="pg-empty__icon">
                      <InfoIcon />
                    </div>
                    <h4 className="pg-empty__title">{t.playground.noResponseTitle}</h4>
                    <span className="pg-empty__desc">{t.playground.noResponseDesc}</span>
                  </div>
                ) : (
                  <div className="pg-answer-details">
                    {selectedHistory ? (
                      <div className="pg-history-detail">
                        <h6 className="pg-history__title">
                          {t.playground.selectedMessage}
                        </h6>
                        <p className="pg-history-detail__text">
                          {selectedHistory.content}
                        </p>
                      </div>
                    ) : null}

                    {selectedGap ? (
                      <div className={`pg-quality pg-quality--${selectedGap.gap.summary}`}>
                        <h6 className="pg-quality__title">{t.playground.qualityGap}</h6>
                        <div className="pg-answer-details__row">
                          <span className="pg-answer-details__label">{t.playground.qualityGap}</span>
                          <span className="pg-answer-details__value">
                            {gapLabel(selectedGap.gap.summary)} ·{" "}
                            {(selectedGap.gap.overlap * 100).toFixed(0)}%
                          </span>
                        </div>
                        <div className="pg-quality__block">
                          <span className="pg-answer-details__label">
                            {t.playground.expectedAnswer}
                          </span>
                          <p className="pg-quality__text">{selectedGap.expectedAnswer}</p>
                        </div>
                        <div className="pg-quality__block">
                          <span className="pg-answer-details__label">
                            {t.playground.modelAnswer}
                          </span>
                          <p className="pg-quality__text">{selectedGap.modelAnswer}</p>
                        </div>
                        {selectedGap.gap.missingTokens.length ? (
                          <p className="pg-quality__missing">
                            {t.playground.missingTerms}:{" "}
                            {selectedGap.gap.missingTokens.join(" · ")}
                          </p>
                        ) : null}
                      </div>
                    ) : null}

                    {selectedHistory?.role === "assistant" ? (
                      <>
                        <div className="pg-answer-details__row">
                          <span className="pg-answer-details__label">
                            {t.playground.provider}
                          </span>
                          <span className="pg-answer-details__value">
                            {selectedHistory.provider || "lexical"}
                          </span>
                        </div>
                        {typeof selectedHistory.confidence === "number" ? (
                          <div className="pg-answer-details__row">
                            <span className="pg-answer-details__label">
                              {t.playground.confidence}
                            </span>
                            <span className="pg-answer-details__value">
                              {(selectedHistory.confidence * 100).toFixed(0)}%
                            </span>
                          </div>
                        ) : null}
                      </>
                    ) : null}

                    {selectedTrace ? (
                      <div className="pg-trace">
                        <h6 className="pg-trace__title">{t.playground.howItWorks}</h6>
                        <p className="pg-trace__total">
                          {t.playground.totalDuration}: {selectedTrace.totalMs}ms
                          {selectedTrace.handoffSuggested
                            ? ` · ${t.howItWorks.handoff}`
                            : ""}
                        </p>
                        <ol className="pg-trace-list">
                          {selectedTrace.steps.map((step) => (
                            <li
                              key={`${step.id}-${step.durationMs}`}
                              className="pg-trace-item"
                            >
                              <div className="pg-trace-item__name">
                                {fa ? step.labelFa : step.label} · {step.status} ·{" "}
                                {step.durationMs}ms
                              </div>
                              {step.detail ? (
                                <p className="pg-trace-item__detail">{step.detail}</p>
                              ) : null}
                            </li>
                          ))}
                        </ol>
                        <p style={{ marginTop: "0.65rem" }}>
                          <Link href="/how-it-works" className="pg-answer-details__label">
                            {t.playground.openFullTrace} →
                          </Link>
                        </p>
                      </div>
                    ) : null}

                    {selectedHistory?.role === "assistant" ? (
                      <div className="pg-answer-details__block">
                        <span className="pg-answer-details__label">
                          {t.playground.sourcesUsed}
                        </span>
                        {selectedHistory.sources?.length ? (
                          <ul className="pg-answer-details__sources">
                            {selectedHistory.sources.map((s) => (
                              <li key={s.id}>
                                <strong>[{s.source}]</strong> {s.title}
                                <em> · {s.score.toFixed(2)}</em>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="pg-muted">{t.playground.noSourcesMatched}</p>
                        )}
                      </div>
                    ) : null}
                  </div>
                )}
              </section>
            </div>
          </aside>
        ) : (
          <button
            type="button"
            className="pg-details-open"
            onClick={() => setDetailsOpen(true)}
          >
            {t.playground.details}
          </button>
        )}
      </div>
    </div>
  );
}

function AlertIcon({ size = 20 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" width={size} height={size} aria-hidden="true">
      <path
        d="M12 8V12M12 16H12.01M3 12C3 13.1819 3.23279 14.3522 3.68508 15.4442C4.13738 16.5361 4.80031 17.5282 5.63604 18.364C6.47177 19.1997 7.46392 19.8626 8.55585 20.3149C9.64778 20.7672 10.8181 21 12 21C13.1819 21 14.3522 20.7672 15.4442 20.3149C16.5361 19.8626 17.5282 19.1997 18.364 18.364C19.1997 17.5282 19.8626 16.5361 20.3149 15.4442C20.7672 14.3522 21 13.1819 21 12C21 10.8181 20.7672 9.64778 20.3149 8.55585C19.8626 7.46392 19.1997 6.47177 18.364 5.63604C17.5282 4.80031 16.5361 4.13738 15.4442 3.68508C14.3522 3.23279 13.1819 3 12 3C10.8181 3 9.64778 3.23279 8.55585 3.68508C7.46392 4.13738 6.47177 4.80031 5.63604 5.63604C4.80031 6.47177 4.13738 7.46392 3.68508 8.55585C3.23279 9.64778 3 10.8181 3 12Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" width="20" height="20" aria-hidden="true">
      <path
        d="M5 12L10 17L20 7"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ChatBubbleIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" width="40" height="40" aria-hidden="true">
      <path
        d="M3 20L4.3 16.1C3.17644 14.4383 2.76999 12.4704 3.15622 10.5623C3.54244 8.65419 4.69506 6.93567 6.39977 5.72628C8.10447 4.51688 10.2453 3.8989 12.4241 3.98724C14.6029 4.07559 16.6715 4.86424 18.2453 6.20656C19.819 7.54889 20.7909 9.35354 20.9801 11.285C21.1693 13.2164 20.563 15.1432 19.2739 16.7071C17.9848 18.271 16.1007 19.3656 13.9718 19.7874C11.8429 20.2091 9.6142 19.9293 7.7 19L3 20Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function InfoIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" width="40" height="40" aria-hidden="true">
      <path
        d="M12 8H12.01M11 12H12V16H13M3 12C3 13.1819 3.23279 14.3522 3.68508 15.4442C4.13738 16.5361 4.80031 17.5282 5.63604 18.364C6.47177 19.1997 7.46392 19.8626 8.55585 20.3149C9.64778 20.7672 10.8181 21 12 21C13.1819 21 14.3522 20.7672 15.4442 20.3149C16.5361 19.8626 17.5282 19.1997 18.364 18.364C19.1997 17.5282 19.8626 16.5361 20.3149 15.4442C20.7672 14.3522 21 13.1819 21 12C21 10.8181 20.7672 9.64778 20.3149 8.55585C19.8626 7.46392 19.1997 6.47177 18.364 5.63604C17.5282 4.80031 16.5361 4.13738 15.4442 3.68508C14.3522 3.23279 13.1819 3 12 3C10.8181 3 9.64778 3.23279 8.55585 3.68508C7.46392 4.13738 6.47177 4.80031 5.63604 5.63604C4.80031 6.47177 4.13738 7.46392 3.68508 8.55585C3.23279 9.64778 3 10.8181 3 12Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ResetIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" width="20" height="20" aria-hidden="true">
      <path
        d="M19.9331 13.0409C19.7442 14.4809 19.167 15.8423 18.2632 16.9791C17.3595 18.1159 16.1633 18.9853 14.803 19.4939C13.4427 20.0026 11.9696 20.1314 10.5417 19.8665C9.1138 19.6016 7.78492 18.953 6.69761 17.9902C5.6103 17.0275 4.80557 15.7869 4.36973 14.4016C3.93389 13.0162 3.88338 11.5384 4.22362 10.1265C4.56385 8.71464 5.282 7.42202 6.30104 6.38728C7.32007 5.35254 8.60156 4.61471 10.0081 4.25292C13.9071 3.25292 17.9431 5.25992 19.4331 8.99992M20 4V9H15"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CollapseIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" width="20" height="20" aria-hidden="true">
      <path
        d="M15 4V20M4 6C4 5.46957 4.21071 4.96086 4.58579 4.58579C4.96086 4.21071 5.46957 4 6 4H18C18.5304 4 19.0391 4.21071 19.4142 4.58579C19.7893 4.96086 20 5.46957 20 6V18C20 18.5304 19.7893 19.0391 19.4142 19.4142C19.0391 19.7893 18.5304 20 18 20H6C5.46957 20 4.96086 19.7893 4.58579 19.4142C4.21071 19.0391 4 18.5304 4 18V6Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
