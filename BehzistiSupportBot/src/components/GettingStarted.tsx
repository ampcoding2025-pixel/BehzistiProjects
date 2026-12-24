"use client";

import type { ReactNode } from "react";
import { PublicSiteHeader } from "@/components/PublicSiteHeader";

export type GettingStartedStepId =
  | "account"
  | "profile"
  | "approval"
  | "chat";

export type GettingStartedStep = {
  id: GettingStartedStepId;
  title: string;
  description: string;
};

export const GETTING_STARTED_STEPS: GettingStartedStep[] = [
  {
    id: "account",
    title: "ورود به سامانه",
    description: "ثبت‌نام یا ورود موفق",
  },
  {
    id: "profile",
    title: "تکمیل اطلاعات",
    description: "انتخاب نقش و حوزه",
  },
  {
    id: "approval",
    title: "راستی آزمایی",
    description: "بررسی و تأیید دسترسی",
  },
  {
    id: "chat",
    title: "دانش و گفتگو",
    description: "بارگذاری و مشاهده اسناد مشترک",
  },
];

type Status = "done" | "current" | "upcoming";

function stepStatus(
  stepId: GettingStartedStepId,
  current: GettingStartedStepId,
): Status {
  const order: GettingStartedStepId[] = [
    "account",
    "profile",
    "approval",
    "chat",
  ];
  const si = order.indexOf(stepId);
  const ci = order.indexOf(current);
  if (si < ci) return "done";
  if (si === ci) return "current";
  return "upcoming";
}

function StepIcon({ id }: { id: GettingStartedStepId }) {
  if (id === "account") {
    return (
      <svg
        aria-hidden="true"
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
        <circle cx="12" cy="7" r="4" />
      </svg>
    );
  }
  if (id === "profile") {
    return (
      <svg
        aria-hidden="true"
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <path d="M14 2v6h6" />
        <path d="M8 13h8M8 17h5" />
      </svg>
    );
  }
  if (id === "approval") {
    return (
      <svg
        aria-hidden="true"
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        <path d="m9 12 2 2 4-4" />
      </svg>
    );
  }
  return (
    <svg
      aria-hidden="true"
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M21 15a4 4 0 0 1-4 4H7l-4 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4z" />
    </svg>
  );
}

function Chevron({ active }: { active: boolean }) {
  return (
    <svg
      aria-hidden="true"
      className={`gs-flow__chevron${active ? " is-active" : ""}`}
      width="28"
      height="38"
      viewBox="0 0 31 42"
      fill="none"
    >
      <path
        fill={active ? "#ebfafc" : "#fff"}
        stroke={active ? "#00bad1" : "#e7e6de"}
        d="M3.196 25.372c-2.761-2.202-2.761-6.4 0-8.601L21.321 2.32c3.603-2.873 8.929-.307 8.929 4.3v28.903c0 4.607-5.326 7.173-8.929 4.3z"
      />
    </svg>
  );
}

type Props = {
  current: GettingStartedStepId;
  displayName?: string;
  heading?: string;
  hint?: string;
  error?: string | null;
  children?: ReactNode;
  footer?: ReactNode;
  /** Landing-page public header (logo + nav). */
  publicHeader?: boolean;
  /** Hide the in-page logo/org/title hero block. */
  hideHero?: boolean;
};

export function GettingStarted({
  current,
  displayName,
  heading,
  hint,
  error,
  children,
  footer,
  publicHeader = false,
  hideHero = false,
}: Props) {
  const title =
    heading ||
    (displayName ? `خوش آمدید، ${displayName}` : "شروع کار با دستیار");

  return (
    <main className="mg-login gs-page" dir="rtl" lang="fa">
      {publicHeader ? <PublicSiteHeader /> : null}
      <div className={`gs-layout${hideHero ? " gs-layout--no-hero" : ""}`}>
        {hideHero ? null : (
          <header className="gs-hero">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/behzisti-logo.png"
              alt=""
              className="mg-login__logo gs-hero__logo"
            />
            <p className="mg-login__org">سازمان بهزیستی کشور</p>
            <h1 id="gs-title" className="mg-login__title gs-hero__title">
              {title}
            </h1>
            {hint ? <p className="mg-login__hint">{hint}</p> : null}
          </header>
        )}

        <section
          className="gs-process"
          aria-labelledby="gs-process-title"
        >
          <div className="gs-process__head">
            <h2 id="gs-process-title" className="gs-process__title">
              فرایند شروع کار با دستیار هوش سازمانی
            </h2>
          </div>

          <div className="gs-process__track-wrap">
            <ol className="gs-process__track" aria-label="مراحل شروع کار">
              {GETTING_STARTED_STEPS.map((step, index) => {
                const status = stepStatus(step.id, current);
                const isLast = index === GETTING_STARTED_STEPS.length - 1;
                return (
                  <li
                    key={step.id}
                    className={`gs-process__item gs-process__item--${status}`}
                    aria-current={status === "current" ? "step" : undefined}
                  >
                    <div className="gs-process__row">
                      <div className={`gs-process__card gs-process__card--${status}`}>
                        <span className="gs-process__icon">
                          {status === "done" ? (
                            <svg
                              aria-hidden="true"
                              width="20"
                              height="20"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2.5"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <path d="M20 6 9 17l-5-5" />
                            </svg>
                          ) : (
                            <StepIcon id={step.id} />
                          )}
                        </span>
                        <span className="gs-process__card-title">
                          {step.title}
                        </span>
                      </div>
                      {!isLast ? (
                        <Chevron active={status === "done" || status === "current"} />
                      ) : null}
                    </div>
                    <p className="gs-process__caption">{step.description}</p>
                  </li>
                );
              })}
            </ol>
          </div>
        </section>

        <section
          className="mg-login__card gs-card"
          aria-labelledby="gs-process-title"
        >
          {hideHero ? (
            <h1 id="gs-title" className="visually-hidden">
              {title}
            </h1>
          ) : null}
          {error ? (
            <div className="mg-login__error" role="alert">
              {error}
            </div>
          ) : null}
          {children ? <div className="gs-panel">{children}</div> : null}
          {footer ? <div className="gs-footer">{footer}</div> : null}
        </section>
      </div>
    </main>
  );
}
