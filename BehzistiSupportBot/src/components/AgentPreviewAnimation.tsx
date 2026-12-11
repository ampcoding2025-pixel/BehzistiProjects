"use client";

import { useEffect, useState } from "react";

type Bubble =
  | { kind: "user"; text: string }
  | { kind: "agent"; text: string }
  | { kind: "typing" }
  | { kind: "chips"; items: string[] };

const SCRIPT: Array<{ at: number; bubbles: Bubble[] }> = [
  {
    at: 0,
    bubbles: [],
  },
  {
    at: 600,
    bubbles: [{ kind: "user", text: "چطور برای خدمات توانبخشی اقدام کنم؟" }],
  },
  {
    at: 1400,
    bubbles: [
      { kind: "user", text: "چطور برای خدمات توانبخشی اقدام کنم؟" },
      { kind: "typing" },
    ],
  },
  {
    at: 2800,
    bubbles: [
      { kind: "user", text: "چطور برای خدمات توانبخشی اقدام کنم؟" },
      {
        kind: "agent",
        text: "می‌توانم مسیر درخواست را مرحله‌به‌مرحله توضیح دهم. ابتدا نوع خدمت را مشخص کنید:",
      },
      {
        kind: "chips",
        items: ["توانبخشی", "معلولیت", "خدمات حمایتی"],
      },
    ],
  },
  {
    at: 5200,
    bubbles: [
      { kind: "user", text: "چطور برای خدمات توانبخشی اقدام کنم؟" },
      {
        kind: "agent",
        text: "می‌توانم مسیر درخواست را مرحله‌به‌مرحله توضیح دهم. ابتدا نوع خدمت را مشخص کنید:",
      },
      {
        kind: "chips",
        items: ["توانبخشی", "معلولیت", "خدمات حمایتی"],
      },
      { kind: "user", text: "توانبخشی" },
    ],
  },
  {
    at: 6000,
    bubbles: [
      { kind: "user", text: "چطور برای خدمات توانبخشی اقدام کنم؟" },
      {
        kind: "agent",
        text: "می‌توانم مسیر درخواست را مرحله‌به‌مرحله توضیح دهم. ابتدا نوع خدمت را مشخص کنید:",
      },
      {
        kind: "chips",
        items: ["توانبخشی", "معلولیت", "خدمات حمایتی"],
      },
      { kind: "user", text: "توانبخشی" },
      { kind: "typing" },
    ],
  },
  {
    at: 7600,
    bubbles: [
      { kind: "user", text: "چطور برای خدمات توانبخشی اقدام کنم؟" },
      {
        kind: "agent",
        text: "می‌توانم مسیر درخواست را مرحله‌به‌مرحله توضیح دهم. ابتدا نوع خدمت را مشخص کنید:",
      },
      {
        kind: "chips",
        items: ["توانبخشی", "معلولیت", "خدمات حمایتی"],
      },
      { kind: "user", text: "توانبخشی" },
      {
        kind: "agent",
        text: "بر اساس دانش سازمانی، مدارک موردنیاز و مراحل ثبت درخواست آماده است. در صورت نیاز گفتگو را به کارشناس منتقل می‌کنم.",
      },
    ],
  },
];

const LOOP_MS = 11000;

export function AgentPreviewAnimation() {
  const [frame, setFrame] = useState(0);
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduceMotion(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (reduceMotion) return;
    let cancelled = false;
    let timer = 0;
    const start = performance.now();

    const tick = (now: number) => {
      if (cancelled) return;
      const t = (now - start) % LOOP_MS;
      let idx = 0;
      for (let i = 0; i < SCRIPT.length; i++) {
        if (SCRIPT[i].at <= t) idx = i;
      }
      setFrame(idx);
      timer = window.requestAnimationFrame(tick);
    };

    timer = window.requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(timer);
    };
  }, [reduceMotion]);

  const bubbles = reduceMotion
    ? SCRIPT[SCRIPT.length - 1].bubbles.filter((b) => b.kind !== "typing")
    : SCRIPT[frame].bubbles;

  return (
    <div className="mg-agent-preview" aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        className="mg-agent-preview__poster"
        src="/landing/behzisti-agent-preview-poster.jpg"
        alt=""
        width={1100}
        height={1467}
        decoding="async"
      />

      <div className="mg-agent-preview__stage">
        <div className="mg-agent-preview__chrome">
          <div className="mg-agent-preview__chrome-bar">
            <span className="mg-agent-preview__dot" />
            <span className="mg-agent-preview__dot" />
            <span className="mg-agent-preview__dot" />
            <span className="mg-agent-preview__chrome-title">
              دستیار هوش سازمانی
            </span>
          </div>

          <div className="mg-agent-preview__messages">
            {bubbles.map((b, i) => {
              if (b.kind === "typing") {
                return (
                  <div
                    key={`typing-${i}`}
                    className="mg-agent-preview__bubble mg-agent-preview__bubble--agent mg-agent-preview__bubble--typing"
                  >
                    <span />
                    <span />
                    <span />
                  </div>
                );
              }
              if (b.kind === "chips") {
                return (
                  <div key={`chips-${i}`} className="mg-agent-preview__chips">
                    {b.items.map((item) => (
                      <span key={item} className="mg-agent-preview__chip">
                        {item}
                      </span>
                    ))}
                  </div>
                );
              }
              return (
                <div
                  key={`${b.kind}-${i}-${b.text.slice(0, 12)}`}
                  className={`mg-agent-preview__bubble mg-agent-preview__bubble--${b.kind}`}
                >
                  {b.text}
                </div>
              );
            })}
          </div>

          <div className="mg-agent-preview__composer">
            <span className="mg-agent-preview__composer-placeholder">
              پیام خود را بنویسید…
            </span>
            <span className="mg-agent-preview__send" />
          </div>
        </div>
      </div>
    </div>
  );
}
