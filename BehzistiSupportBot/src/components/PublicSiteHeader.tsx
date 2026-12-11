"use client";

import { useState } from "react";

type Props = {
  active?: "faq" | "guide" | "login";
};

export function PublicSiteHeader({ active }: Props) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  function goToLogin() {
    setMobileNavOpen(false);
    if (typeof window === "undefined") return;
    if (window.location.pathname === "/login") {
      const el = document.getElementById("login");
      if (!el) return;
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      el.classList.add("is-login-focus");
      window.setTimeout(() => el.classList.remove("is-login-focus"), 1200);
      return;
    }
    window.location.href = "/login#login";
  }

  return (
    <header
      className={`mg-public-header${mobileNavOpen ? " is-nav-open" : ""}`}
      data-nav-bar=""
      data-nav-state={mobileNavOpen ? "mobile-open" : "closed"}
    >
      <div className="mg-public-header__bar">
        <a
          href="/login"
          className="mg-public-header__logo"
          aria-label="دستیار هوش سازمانی — صفحه ورود"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/behzisti-logo.png"
            alt=""
            className="mg-public-header__logo-img"
            width={42}
            height={55}
          />
        </a>

        <nav className="mg-public-header__nav" aria-label="ناوبری اصلی">
          <ul className="mg-public-header__nav-list">
            <li>
              <a
                href="/guide"
                className={`mg-public-header__nav-link${
                  active === "guide" ? " is-active" : ""
                }`}
              >
                راهنما
              </a>
            </li>
            <li>
              <a
                href="/login#faq"
                className={`mg-public-header__nav-link${
                  active === "faq" ? " is-active" : ""
                }`}
                onClick={() => setMobileNavOpen(false)}
              >
                پرسش‌های متداول
              </a>
            </li>
          </ul>
        </nav>

        <div className="mg-public-header__actions">
          <button
            type="button"
            className={`mg-public-header__login${
              active === "login" ? " is-active" : ""
            }`}
            onClick={goToLogin}
          >
            ورود
          </button>
          <button
            type="button"
            className="mg-public-header__menu"
            aria-controls="mg-public-mobile-nav"
            aria-expanded={mobileNavOpen}
            aria-label={mobileNavOpen ? "بستن منو" : "منو"}
            onClick={() => setMobileNavOpen((v) => !v)}
          >
            {mobileNavOpen ? (
              <svg
                aria-hidden="true"
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            ) : (
              <svg
                aria-hidden="true"
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            )}
          </button>
        </div>
      </div>

      <div
        id="mg-public-mobile-nav"
        className="mg-public-header__mobile"
        hidden={!mobileNavOpen}
      >
        <ul className="mg-public-header__mobile-list">
          <li>
            <button type="button" onClick={goToLogin}>
              ورود
            </button>
          </li>
          <li>
            <a href="/guide" onClick={() => setMobileNavOpen(false)}>
              راهنما
            </a>
          </li>
          <li>
            <a href="/login#faq" onClick={() => setMobileNavOpen(false)}>
              پرسش‌های متداول
            </a>
          </li>
        </ul>
      </div>
    </header>
  );
}
