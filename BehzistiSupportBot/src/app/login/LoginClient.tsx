"use client";

import { FormEvent, useEffect, useState } from "react";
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
    a: "با «ورود از طریق درگاه دولت من» یا «ورود سازمانی (SSO)» وارد شوید. اگر SSO ندارید، «SSO ندارید؟» را بزنید و از فرم ورود یا ثبت‌نام استفاده کنید.",
  },
  {
    q: "تفاوت ورود سازمانی و ورود چیست؟",
    a: "ورود سازمانی و دولت من از طریق درگاه احراز هویت بهزیستی (و در صورت انتخاب، دولت من) انجام می‌شود. ورود/ثبت‌نام برای کاربران پایگاه دادهٔ همین سامانه است.",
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
  const [busy, setBusy] = useState<
    "local" | "sso" | "dolatman" | "register" | null
  >(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [dolatmanResume, setDolatmanResume] = useState(false);

  const DOLATMAN_PHASE_KEY = "behzisti_dolatman_phase";

  useEffect(() => {
    if (!ssoLogout) return;

    // Next SSO click must force IdP login form (session was cleared).
    try {
      sessionStorage.setItem("behzisti_sso_force_login", "1");
      sessionStorage.removeItem(DOLATMAN_PHASE_KEY);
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

  // After DolatMan, IdP often lands on dargah instead of VerifySSO.
  // When the user returns here, complete OAuth with the existing IdP session.
  useEffect(() => {
    if (typeof window === "undefined" || ssoLogout) return;
    let phase: string | null = null;
    try {
      phase = sessionStorage.getItem(DOLATMAN_PHASE_KEY);
    } catch {
      return;
    }
    if (phase !== "awaiting_idp") return;
    setDolatmanResume(true);
    const forceResume = params.get("dolatman_resume") === "1";
    if (!forceResume) return;
    try {
      sessionStorage.removeItem(DOLATMAN_PHASE_KEY);
    } catch {
      /* ignore */
    }
    setBusy("dolatman");
    window.location.href = "/LoginSSO";
  }, [ssoLogout, params]);

  function completeDolatmanIntoApp() {
    setFormError(null);
    setBusy("dolatman");
    try {
      sessionStorage.removeItem(DOLATMAN_PHASE_KEY);
      sessionStorage.removeItem("behzisti_sso_prefer_dolatman");
    } catch {
      /* ignore */
    }
    // No prompt=login: reuse IdP session established by DolatMan → VerifySSO → app.
    window.location.href = "/LoginSSO";
  }

  function goSso(opts?: { forceLogin?: boolean; via?: "org" | "dolatman" }) {
    setFormError(null);
    setBusy(opts?.via === "dolatman" ? "dolatman" : "sso");
    // Only force prompt=login after logout (or DolatMan entry); otherwise reuse IdP session.
    let forceLogin = Boolean(opts?.forceLogin);
    try {
      if (sessionStorage.getItem("behzisti_sso_force_login") === "1") {
        forceLogin = true;
        sessionStorage.removeItem("behzisti_sso_force_login");
      }
      if (opts?.via === "dolatman") {
        const phase = sessionStorage.getItem(DOLATMAN_PHASE_KEY);
        // Second click after DolatMan: finish OAuth into our app (same as normal SSO).
        if (phase === "awaiting_idp" || dolatmanResume) {
          completeDolatmanIntoApp();
          return;
        }
        // First click: open IdP sign-in so «ورود از طریق درگاه دولت من» is available.
        sessionStorage.setItem(DOLATMAN_PHASE_KEY, "awaiting_idp");
        sessionStorage.setItem("behzisti_sso_prefer_dolatman", "1");
        forceLogin = true;
      }
    } catch {
      /* ignore */
    }
    window.location.href = forceLogin
      ? "/LoginSSO?prompt=login"
      : "/LoginSSO";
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
      window.location.href = data.next || "/overview";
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
              <div
                className="mg-login__auth-actions mg-login__auth-actions--stack"
                role="group"
                aria-label="روش ورود"
              >
                {dolatmanResume ? (
                  <button
                    type="button"
                    className="mg-login__cta mg-login__cta--dolatman mg-login__cta--full"
                    disabled={busy !== null}
                    onClick={completeDolatmanIntoApp}
                  >
                    {busy === "dolatman"
                      ? "در حال ورود به دستیار…"
                      : "تکمیل ورود به دستیار (پس از دولت من)"}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="mg-login__cta mg-login__cta--dolatman mg-login__cta--full"
                    disabled={busy !== null}
                    onClick={() => goSso({ via: "dolatman", forceLogin: true })}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src="https://my.behzisti.gov.ir/dargah/assets/dolatMan-UC3BYVMv.png"
                      alt=""
                      className="mg-login__dolatman-icon"
                      width={20}
                      height={20}
                    />
                    {busy === "dolatman"
                      ? "در حال انتقال به دولت من…"
                      : "ورود از طریق درگاه دولت من"}
                  </button>
                )}
                <div className="mg-login__auth-actions mg-login__auth-actions--row">
                  <button
                    type="button"
                    className="mg-login__cta mg-login__cta--sso"
                    disabled={busy !== null}
                    onClick={() => goSso({ via: "org" })}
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
                <p className="mg-login__auth-note">
                  {dolatmanResume
                    ? "ورود دولت من انجام شده. «تکمیل ورود» را بزنید تا مثل ورود سازمانی وارد دستیار شوید."
                    : "پس از ورود با دولت من، اگر به صفحهٔ سامانه‌های درگاه رفتید، به همین صفحه برگردید و دوباره دکمه را بزنید تا وارد دستیار شوید."}
                </p>
              </div>

              {showLocalPanel ? (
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
