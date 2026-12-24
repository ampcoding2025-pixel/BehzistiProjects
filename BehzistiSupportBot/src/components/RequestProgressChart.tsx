"use client";

import type { RequestProgress } from "@/lib/didban/cookie-workflow";

type Props = {
  progress: RequestProgress;
  dir?: "rtl" | "ltr";
};

const STATE_LABEL: Record<
  string,
  { fa: string; en: string; className: string }
> = {
  done: { fa: "طی‌شده", en: "Passed", className: "rp-step--done" },
  current: { fa: "فعلی", en: "Current", className: "rp-step--current" },
  remaining: { fa: "باقی‌مانده", en: "Remaining", className: "rp-step--remaining" },
  skipped: { fa: "ردشده", en: "Skipped", className: "rp-step--skipped" },
};

export function RequestProgressChart({ progress, dir = "rtl" }: Props) {
  const fa = dir === "rtl";
  const ordered = [...progress.steps].sort((a, b) => a.order - b.order);

  return (
    <div
      className="rp-chart"
      dir={dir}
      data-testid="request-progress"
      aria-label={
        fa
          ? `پیشرفت درخواست ${progress.cookieId}`
          : `Request ${progress.cookieId} progress`
      }
    >
      <div className="rp-chart__head">
        <strong className="rp-chart__title">
          {fa ? "پیگیری درخواست" : "Request tracking"} #{progress.cookieId}
        </strong>
        <span className="rp-chart__meta">
          {progress.subject}
          {progress.subjectClassName ? ` · ${progress.subjectClassName}` : ""}
        </span>
        <div className="rp-chart__badges">
          <span className={`rp-badge ${progress.isOpen ? "rp-badge--open" : "rp-badge--closed"}`}>
            {progress.isOpen
              ? fa
                ? "باز / در انتظار"
                : "Open / pending"
              : fa
                ? "بسته‌شده"
                : "Closed"}
          </span>
          <span className="rp-badge rp-badge--count">
            {fa
              ? `${progress.passed} طی‌شده · ${progress.remaining} باقی`
              : `${progress.passed} passed · ${progress.remaining} left`}
          </span>
          {progress.source === "demo" ? (
            <span className="rp-badge rp-badge--demo">
              {fa ? "نمایش آزمایشی" : "Demo"}
            </span>
          ) : (
            <span className="rp-badge rp-badge--live">Didban</span>
          )}
        </div>
      </div>

      {progress.currentStepName ? (
        <p className="rp-chart__current">
          {fa ? "گام فعلی:" : "Current step:"}{" "}
          <strong>{progress.currentStepName}</strong>
        </p>
      ) : null}

      <ol className="rp-chart__flow">
        {ordered.map((step) => {
          const label = STATE_LABEL[step.state] || STATE_LABEL.remaining;
          return (
            <li
              key={step.id}
              className={`rp-step ${label.className}`}
              data-state={step.state}
            >
              <span className="rp-step__mark" aria-hidden="true">
                {step.state === "done" ? "✓" : step.state === "current" ? "●" : "○"}
              </span>
              <div className="rp-step__body">
                <div className="rp-step__title-row">
                  <strong>
                    {step.order}. {step.title}
                  </strong>
                  <em>{fa ? label.fa : label.en}</em>
                </div>
                {step.detail ? <p>{step.detail}</p> : null}
              </div>
            </li>
          );
        })}
      </ol>

      {progress.pathNote ? (
        <p className="rp-chart__note">{progress.pathNote}</p>
      ) : null}
    </div>
  );
}
