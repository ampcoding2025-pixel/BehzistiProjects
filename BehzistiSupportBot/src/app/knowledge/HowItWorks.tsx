"use client";

import { useCallback, useEffect, useState } from "react";
import { useLocale } from "@/lib/i18n/locale";
import type { AgentTrace, AgentTraceStepStatus } from "@/lib/agent-trace";
import "./how-it-works.css";

type PipelineStep = {
  id: string;
  label: string;
  labelFa: string;
  description: string;
  descriptionFa: string;
};

type TracePayload = {
  pipeline: PipelineStep[];
  provider?: string;
  providerStatuses?: Record<string, { connected?: boolean; model?: string | null; error?: string | null }>;
  ollama?: { enabled?: boolean; model?: string; baseUrl?: string };
  traces: AgentTrace[];
};

function statusClass(status: AgentTraceStepStatus): string {
  return `hiw-status hiw-status--${status}`;
}

export function HowItWorks() {
  const { locale, t } = useLocale();
  const fa = locale === "fa";
  const [data, setData] = useState<TracePayload | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/agent-trace?limit=40", { cache: "no-store" });
      const json = (await res.json()) as TracePayload & { error?: string };
      if (!res.ok) throw new Error(json.error || "Failed to load traces");
      setData(json);
      setSelectedId((prev) => prev || json.traces[0]?.id || null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 8000);
    return () => clearInterval(timer);
  }, [load]);

  const selected = data?.traces.find((x) => x.id === selectedId) || data?.traces[0] || null;

  return (
    <div className="hiw">
      <header className="hiw-header">
        <div>
          <h5 className="hiw-header__title">{t.howItWorks.title}</h5>
          <p className="hiw-header__desc">{t.howItWorks.description}</p>
        </div>
        <div className="hiw-actions">
          {data?.provider ? (
            <span className="hiw-badge">
              {t.howItWorks.activeProvider}: {data.provider}
              {data.ollama?.model ? ` · ${data.ollama.model}` : ""}
            </span>
          ) : null}
          <button type="button" className="hiw-btn" onClick={() => void load()} disabled={loading}>
            {t.howItWorks.refresh}
          </button>
          <a className="hiw-btn hiw-btn--primary" href="/playground">
            {t.howItWorks.openPlayground}
          </a>
        </div>
      </header>

      {error ? <p className="hiw-empty">{error}</p> : null}

      <div className="hiw-grid">
        <section className="hiw-card" aria-label={t.howItWorks.pipelineTitle}>
          <h3 className="hiw-card__title">{t.howItWorks.pipelineTitle}</h3>
          <ol className="hiw-pipeline">
            {(data?.pipeline || []).map((step, idx) => (
              <li key={step.id} className="hiw-pipeline__item">
                <span className="hiw-pipeline__dot">{idx + 1}</span>
                <div>
                  <p className="hiw-pipeline__label">
                    {fa ? step.labelFa : step.label}
                  </p>
                  <p className="hiw-pipeline__desc">
                    {fa ? step.descriptionFa : step.description}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className="hiw-card" aria-label={t.howItWorks.recentTraces}>
          <h3 className="hiw-card__title">{t.howItWorks.recentTraces}</h3>
          {loading && !data ? (
            <p className="hiw-empty">{t.howItWorks.loading}</p>
          ) : !data?.traces.length ? (
            <p className="hiw-empty">{t.howItWorks.emptyTraces}</p>
          ) : (
            <ul className="hiw-traces">
              {data.traces.map((tr) => (
                <li key={tr.id}>
                  <button
                    type="button"
                    className={`hiw-trace-btn${selected?.id === tr.id ? " is-active" : ""}`}
                    onClick={() => setSelectedId(tr.id)}
                  >
                    <p className="hiw-trace-btn__q">{tr.question}</p>
                    <p className="hiw-trace-btn__meta">
                      {tr.provider}
                      {tr.model ? ` · ${tr.model}` : ""}
                      {` · ${tr.totalMs}ms`}
                      {typeof tr.confidence === "number"
                        ? ` · ${(tr.confidence * 100).toFixed(0)}%`
                        : ""}
                      {tr.handoffSuggested ? ` · ${t.howItWorks.handoff}` : ""}
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="hiw-card" aria-label={t.howItWorks.stepDetail}>
        <h3 className="hiw-card__title">{t.howItWorks.stepDetail}</h3>
        {!selected ? (
          <p className="hiw-empty">{t.howItWorks.selectTrace}</p>
        ) : (
          <>
            <div className="hiw-meta">
              <span className="hiw-chip">
                {t.howItWorks.session}: {selected.sessionId.slice(0, 8)}…
              </span>
              <span className="hiw-chip">
                {t.howItWorks.provider}: {selected.provider}
              </span>
              {selected.model ? (
                <span className="hiw-chip">
                  {t.howItWorks.model}: {selected.model}
                </span>
              ) : null}
              <span className="hiw-chip">
                {t.howItWorks.duration}: {selected.totalMs}ms
              </span>
              <span className="hiw-chip">
                {t.howItWorks.status}: {selected.status}
              </span>
              {selected.handoffSuggested ? (
                <span className="hiw-chip">{t.howItWorks.handoff}</span>
              ) : null}
            </div>
            <ol className="hiw-steps">
              {selected.steps.map((step) => (
                <li key={`${selected.id}-${step.id}-${step.durationMs}`} className="hiw-step">
                  <div className="hiw-step__top">
                    <span className="hiw-step__name">
                      {fa ? step.labelFa : step.label}{" "}
                      <span className={statusClass(step.status)}>{step.status}</span>
                    </span>
                    <span className="hiw-step__ms">{step.durationMs}ms</span>
                  </div>
                  {step.detail ? <p className="hiw-step__detail">{step.detail}</p> : null}
                </li>
              ))}
            </ol>
          </>
        )}
      </section>
    </div>
  );
}
