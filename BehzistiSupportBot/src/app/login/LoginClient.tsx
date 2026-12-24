"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { PublicSiteHeader } from "@/components/PublicSiteHeader";
import { AgentPreviewAnimation } from "@/components/AgentPreviewAnimation";

const FAQS: Array<{ q: string; a: string }> = [
  {
    q: "دستیار هوش سازمانی دقیقاً چیست؟",
    a: "یک دستیار پاسخگویی مبتنی بر دانش سازمانی سازمان بهزیستی است که پس از افزودن منابع (وب‌سایت، FAQ، بخشنامه، فایل) روشن می‌شود. فقط سؤال را پاسخ نمی‌دهد؛ می‌تواند مسیر خدمات را توضیح دهد، پیگیری درخواست را راهنمایی کند و در صورت نیاز گفتگو را به کارشناس منتقل کند.",
  },
  {
    q: "چگونه وارد شوم؟",
    a: "با «ورود سازمانی (SSO)» وارد شوید. در صفحهٔ درگاه بهزیستی می‌توانید کدملی/رمز یا «ورود از طریق درگاه دولت من» را انتخاب کنید. اگر SSO ندارید، «SSO ندارید؟» را بزنید.",
  },
  {
    q: "تفاوت ورود سازمانی و ورود چیست؟",
    a: "ورود سازمانی از طریق درگاه احراز هویت بهزیستی انجام می‌شود (شامل گزینهٔ دولت من روی همان صفحه). ورود/ثبت‌نام برای کاربران پایگاه دادهٔ همین سامانه است.",
  },
  {
    q: "دستیار از کجا می‌فهمد درباره سازمان چه بگوید؟",
    a: "از منابعی که شما تعیین می‌کنید: دانش FAQ، بخشنامه‌ها، قوانین، فایل‌های بارگذاری‌شده و در صورت فعال بودن، داده‌های مرتبط مثل دیده‌بان یا گردش‌کار ICF.",
  },
  {
    q: "آیا فقط برای وب‌سایت است یا داخل سامانه‌ها هم کار می‌کند؟",
    a: "هم می‌تواند روی وب‌سایت/پرتال با ویجت گفتگو قرار بگیرد و هم داخل فضای کاری سازمانی (مهارت‌ها، دانش، پلی‌گراند، پیگیری درخواست).",
  },
];

type LocalMode = "login" | "register";

type Props = {
  idpLogoutUrl?: string | null;
};

export function LoginClient({ idpLogoutUrl }: Props) {
  const params = useSearchParams();
  const router = useRouter();
  const errorParam = params.get("error");
  const ssoLogout = params.get("sso_logout") === "1";
  const nextPath = params.get("next") || "";

  const ssoErrorFa = (() => {
    if (!errorParam) return null;
    if (errorParam === "invalid_state") {
      return "ورود سازمانی ناقص ماند (نشست امنیتی). دوباره «ورود سازمانی» را بزنید و صفحه را وسط کار رفرش نکنید.";
    }
    if (errorParam === "missing_code_or_state") {
      return "پاسخ درگاه سازمانی ناقص بود. دوباره از «ورود سازمانی» وارد شوید.";
    }
    if (errorParam === "access_denied") {
      return "ورود سازمانی رد شد یا لغو شد.";
    }
    return errorParam;
  })();

  const [showLocalPanel, setShowLocalPanel] = useState(false);
  const [localMode, setLocalMode] = useState<LocalMode>("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [busy, setBusy] = useState<"local" | "sso" | "register" | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  /** True while IdP/دولت من runs in a popup; parent finishes OAuth into the app. */
  const [ssoWaiting, setSsoWaiting] = useState(false);

  /** Set when SSO authorize starts; IdP may land on dargah after دولت من instead of VerifySSO. */
  const SSO_PENDING_KEY = "behzisti_sso_pending";
  const ssoPopupRef = useRef<Window | null>(null);
  const ssoWatchCleanupRef = useRef<(() => void) | null>(null);
  const ssoCompletingRef = useRef(false);
  const ssoBlurredAtRef = useRef(0);

  function clearSsoWatch() {
    ssoWatchCleanupRef.current?.();
    ssoWatchCleanupRef.current = null;
  }

  function finishSsoIntoApp() {
    if (ssoCompletingRef.current) return;
    ssoCompletingRef.current = true;
    clearSsoWatch();
    try {
      sessionStorage.removeItem(SSO_PENDING_KEY);
    } catch {
      /* ignore */
    }
    try {
      ssoPopupRef.current?.close();
    } catch {
      /* ignore */
    }
    ssoPopupRef.current = null;
    setBusy("sso");
    setSsoWaiting(true);
    // No prompt: reuse IdP session from دولت من / organizational login → VerifySSO → app.
    window.location.href = "/LoginSSO";
  }

  function startSsoWatch(popup: Window) {
    clearSsoWatch();
    ssoCompletingRef.current = false;
    ssoBlurredAtRef.current = 0;
    let bouncedPopup = false;

    const enterAppIfAuthed = async () => {
      try {
        const res = await fetch("/api/auth/me", {
          credentials: "include",
          cache: "no-store",
        });
        const data = (await res.json()) as { authenticated?: boolean };
        if (!data.authenticated) return false;
        clearSsoWatch();
        try {
          sessionStorage.removeItem(SSO_PENDING_KEY);
        } catch {
          /* ignore */
        }
        try {
          popup.close();
        } catch {
          /* ignore */
        }
        ssoPopupRef.current = null;
        window.location.href = "/knowledge";
        return true;
      } catch {
        return false;
      }
    };

    /** After دولت من, IdP sits on dargah/systems — send popup back to LoginSSO. */
    const bouncePopupToFinish = () => {
      if (bouncedPopup || ssoCompletingRef.current) return;
      bouncedPopup = true;
      try {
        popup.location.href = `${window.location.origin}/LoginSSO`;
      } catch {
        finishSsoIntoApp();
      }
    };

    const onBlur = () => {
      ssoBlurredAtRef.current = Date.now();
    };

    const maybeCompleteAfterReturn = () => {
      const blurredAt = ssoBlurredAtRef.current;
      // User left this tab for IdP/دولت من, then came back — finish OAuth.
      if (!blurredAt || Date.now() - blurredAt < 4000) return;
      void enterAppIfAuthed().then((ok) => {
        if (!ok) bouncePopupToFinish();
      });
    };

    const onFocus = () => {
      maybeCompleteAfterReturn();
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") maybeCompleteAfterReturn();
    };

    const timer = window.setInterval(() => {
      void (async () => {
        if (await enterAppIfAuthed()) return;

        let closed = false;
        try {
          closed = popup.closed;
        } catch {
          closed = true;
        }
        if (closed) {
          finishSsoIntoApp();
          return;
        }

        // If popup already returned to our origin (normal SSO), follow it.
        try {
          const href = popup.location.href;
          if (
            href &&
            href.startsWith(window.location.origin) &&
            !href.includes("/LoginSSO") &&
            !href.includes("/login")
          ) {
            if (await enterAppIfAuthed()) return;
            clearSsoWatch();
            window.location.href = href;
          }
        } catch {
          /* still on IdP — expected until bounce/finish */
        }
      })();
    }, 1600);

    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);

    ssoWatchCleanupRef.current = () => {
      window.clearInterval(timer);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }

  useEffect(() => {
    return () => clearSsoWatch();
  }, []);

  useEffect(() => {
    if (!ssoLogout) return;

    // Next SSO click must force IdP login form (session was cleared).
    try {
      sessionStorage.setItem("behzisti_sso_force_login", "1");
      sessionStorage.removeItem(SSO_PENDING_KEY);
    } catch {
      /* ignore */
    }

    let iframe: HTMLIFrameElement | null = null;
    let timer = 0;
    if (idpLogoutUrl) {
      iframe = document.createElement("iframe");
      iframe.src = idpLogoutUrl;
      iframe.title = "sso-logout";
      iframe.setAttribute("aria-hidden", "true");
      iframe.style.cssText =
        "position:absolute;width:0;height:0;border:0;visibility:hidden;pointer-events:none";
      document.body.appendChild(iframe);
      timer = window.setTimeout(() => {
        iframe?.remove();
        iframe = null;
      }, 4000);
    }

    router.replace("/login", { scroll: false });

    return () => {
      if (timer) window.clearTimeout(timer);
      iframe?.remove();
    };
  }, [ssoLogout, idpLogoutUrl, router]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.location.hash !== "#login") return;
    const el = document.getElementById("login");
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  // Same-tab fallback: if authorize was full-page and دولت من left user on dargah,
  // opening /login again (pending) finishes OAuth like password login.
  useEffect(() => {
    if (typeof window === "undefined" || ssoLogout || ssoWaiting) return;
    if (errorParam) {
      try {
        sessionStorage.removeItem(SSO_PENDING_KEY);
      } catch {
        /* ignore */
      }
      return;
    }
    let pending = false;
    try {
      pending = sessionStorage.getItem(SSO_PENDING_KEY) === "1";
    } catch {
      return;
    }
    if (!pending) return;
    try {
      sessionStorage.removeItem(SSO_PENDING_KEY);
    } catch {
      /* ignore */
    }
    setBusy("sso");
    window.location.href = "/LoginSSO";
  }, [ssoLogout, errorParam, ssoWaiting]);

  function goSso() {
    setFormError(null);
    setBusy("sso");
    ssoCompletingRef.current = false;

    let forceLogin = false;
    try {
      if (sessionStorage.getItem("behzisti_sso_force_login") === "1") {
        forceLogin = true;
        sessionStorage.removeItem("behzisti_sso_force_login");
      }
      sessionStorage.setItem(SSO_PENDING_KEY, "1");
    } catch {
      /* ignore */
    }

    const startUrl = forceLogin ? "/LoginSSO?prompt=login" : "/LoginSSO";

    // Keep this tab on /login so after دولت من → dargah/systems we can still
    // complete OAuth and land in the app (IdP does not return to VerifySSO).
    const popup = window.open(
      startUrl,
      "behzisti_sso",
      "popup=yes,width=560,height=780,scrollbars=yes,resizable=yes",
    );

    if (!popup || popup.closed) {
      window.location.href = startUrl;
      return;
    }

    ssoPopupRef.current = popup;
    setSsoWaiting(true);
    try {
      popup.focus();
    } catch {
      /* ignore */
    }
    startSsoWatch(popup);
  }

  function cancelSsoWait() {
    clearSsoWatch();
    ssoCompletingRef.current = false;
    try {
      ssoPopupRef.current?.close();
    } catch {
      /* ignore */
    }
    ssoPopupRef.current = null;
    try {
      sessionStorage.removeItem(SSO_PENDING_KEY);
    } catch {
      /* ignore */
    }
    setSsoWaiting(false);
    setBusy(null);
  }

  async function submitLocal(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!username.trim() || !password) {
      setFormError("نام کاربری و رمز عبور را وارد کنید.");
      return;
    }
    if (localMode === "register" && password.length < 6) {
      setFormError("رمز عبور باید حداقل ۶ نویسه باشد.");
      return;
    }

    const isRegister = localMode === "register";
    setBusy(isRegister ? "register" : "local");
    try {
      const res = await fetch(
        isRegister ? "/api/auth/local-register" : "/api/auth/local-login",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            username: username.trim(),
            password,
            displayName: displayName.trim() || undefined,
            next: nextPath || undefined,
          }),
        },
      );
      const data = (await res.json()) as { error?: string; next?: string };
      if (!res.ok) {
        setFormError(
          data.error ||
            (isRegister ? "ثبت‌نام ناموفق بود." : "ورود ناموفق بود."),
        );
        setBusy(null);
        return;
      }
      window.location.href = data.next || "/knowledge";
    } catch {
      setFormError("ارتباط با سرور برقرار نشد. دوباره تلاش کنید.");
      setBusy(null);
    }
  }

  return (
    <main className="mg-login" dir="rtl" lang="fa">
      <PublicSiteHeader active="login" />

      <div className="mg-login__page">
        <div className="mg-login__grid">
          <section className="mg-login__copy" aria-labelledby="mg-login-title">
            <div className="mg-login__intro">
              <h1 id="mg-login-title" className="mg-login__title">
                دستیار هوش سازمانی
              </h1>
            </div>

            {ssoErrorFa || formError ? (
              <div className="mg-login__error" role="alert">
                {formError || ssoErrorFa}
              </div>
            ) : null}

            <div id="login" className="mg-login__form-stack">
              {ssoWaiting ? (
                <div className="mg-login__sso-wait" role="status" aria-live="polite">
                  <p className="mg-login__sso-wait-title">
                    در انتظار تکمیل ورود سازمانی…
                  </p>
                  <p className="mg-login__auth-note">
                    در پنجرهٔ بازشده وارد شوید؛ پس از موفقیت به‌صورت خودکار به
                    سامانه می‌آید.
                  </p>
                  <div className="mg-login__auth-actions">
                    <button
                      type="button"
                      className="mg-login__cta mg-login__cta--sso"
                      onClick={finishSsoIntoApp}
                    >
                      ورود به سامانه
                    </button>
                    <button
                      type="button"
                      className="mg-login__cta mg-login__cta--local"
                      onClick={cancelSsoWait}
                    >
                      انصراف
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div
                    className="mg-login__auth-actions"
                    role="group"
                    aria-label="روش ورود"
                  >
                    <button
                      type="button"
                      className="mg-login__cta mg-login__cta--sso"
                      disabled={busy !== null}
                      onClick={goSso}
                    >
                      {busy === "sso" ? "در حال انتقال…" : "ورود سازمانی (SSO)"}
                    </button>
                    <button
                      type="button"
                      className={`mg-login__cta mg-login__cta--local${
                        showLocalPanel ? " is-active" : ""
                      }`}
                      disabled={busy !== null}
                      aria-expanded={showLocalPanel}
                      onClick={() => {
                        setFormError(null);
                        setShowLocalPanel((v) => !v);
                      }}
                    >
                      SSO ندارید؟
                    </button>
                  </div>
                </>
              )}

              {showLocalPanel && !ssoWaiting ? (
                <div className="mg-login__url-card mg-login__auth-card">
                  <div
                    className="mg-login__local-tabs"
                    role="tablist"
                    aria-label="ورود یا ثبت‌نام"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={localMode === "login"}
                      className={`mg-login__local-tab${
                        localMode === "login" ? " is-active" : ""
                      }`}
                      disabled={busy !== null}
                      onClick={() => {
                        setLocalMode("login");
                        setFormError(null);
                      }}
                    >
                      ورود
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={localMode === "register"}
                      className={`mg-login__local-tab${
                        localMode === "register" ? " is-active" : ""
                      }`}
                      disabled={busy !== null}
                      onClick={() => {
                        setLocalMode("register");
                        setFormError(null);
                      }}
                    >
                      ثبت‌نام
                    </button>
                  </div>

                  <form
                    className="mg-login__auth-form"
                    onSubmit={(e) => void submitLocal(e)}
                  >
                    {localMode === "register" ? (
                      <label className="mg-login__field">
                        <span>نام نمایشی</span>
                        <input
                          name="displayName"
                          type="text"
                          autoComplete="name"
                          value={displayName}
                          onChange={(e) => setDisplayName(e.target.value)}
                          placeholder="نام و نام خانوادگی"
                          disabled={busy !== null}
                        />
                      </label>
                    ) : null}
                    <label className="mg-login__field">
                      <span>نام کاربری</span>
                      <input
                        name="username"
                        type="text"
                        autoComplete="username"
                        autoFocus
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="نام کاربری"
                        disabled={busy !== null}
                        required
                      />
                    </label>
                    <label className="mg-login__field">
                      <span>رمز عبور</span>
                      <span className="mg-login__password-wrap">
                        <input
                          name="password"
                          type={showPassword ? "text" : "password"}
                          autoComplete={
                            localMode === "register"
                              ? "new-password"
                              : "current-password"
                          }
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder={
                            localMode === "register"
                              ? "حداقل ۶ نویسه"
                              : "رمز عبور"
                          }
                          disabled={busy !== null}
                          required
                        />
                        <button
                          type="button"
                          className="mg-login__password-toggle"
                          aria-label={
                            showPassword ? "مخفی کردن رمز عبور" : "نمایش رمز عبور"
                          }
                          aria-pressed={showPassword}
                          disabled={busy !== null}
                          onClick={() => setShowPassword((v) => !v)}
                        >
                          {showPassword ? (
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
                              <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                              <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                              <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
                              <path d="M1 1l22 22" />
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
                              <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                              <circle cx="12" cy="12" r="3" />
                            </svg>
                          )}
                        </button>
                      </span>
                    </label>
                    <button
                      type="submit"
                      className="mg-login__cta mg-login__cta--local mg-login__cta--full"
                      disabled={busy !== null}
                    >
                      {busy === "register"
                        ? "در حال ثبت‌نام…"
                        : busy === "local"
                          ? "در حال ورود…"
                          : localMode === "register"
                            ? "ثبت‌نام و ادامه"
                            : "ورود"}
                    </button>
                  </form>
                </div>
              ) : null}
            </div>
          </section>

          <aside
            className="mg-login__preview"
            aria-label="پیش‌نمایش متحرک دستیار هوش سازمانی"
          >
            <AgentPreviewAnimation />
          </aside>
        </div>
      </div>

      <section
        id="faq"
        className="mg-faq"
        aria-label="پرسش‌های متداول"
        data-slot="faq"
      >
        <div className="mg-faq__inner">
          <div className="mg-faq__title-col">
            <h2 className="mg-faq__heading-fa">پرسش‌های متداول</h2>
          </div>
          <ul className="mg-faq__list">
            {FAQS.map((item) => (
              <li key={item.q}>
                <details className="mg-faq__item" name="behzisti-landing-faq">
                  <summary className="mg-faq__summary">
                    <span className="mg-faq__q">{item.q}</span>
                    <span className="mg-faq__icon" aria-hidden="true">
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        width="24"
                        height="24"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M12 5l0 14" />
                        <path d="M5 12l14 0" />
                      </svg>
                    </span>
                  </summary>
                  <div className="mg-faq__answer">
                    <p>{item.a}</p>
                  </div>
                </details>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </main>
  );
}
