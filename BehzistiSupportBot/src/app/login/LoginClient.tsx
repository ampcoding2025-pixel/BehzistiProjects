"use client";

import { useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";

type Props = {
  /** Absolute IdP logout URL for silent session end (optional). */
  idpLogoutUrl?: string | null;
};

export function LoginClient({ idpLogoutUrl }: Props) {
  const params = useSearchParams();
  const router = useRouter();
  const error = params.get("error");
  const ssoLogout = params.get("sso_logout") === "1";

  useEffect(() => {
    if (!ssoLogout) return;

    // Org IdP does not redirect back via returnUrl — end IdP session quietly here.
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

  return (
    <main className="mg-login" dir="rtl">
      <div className="mg-login__shell">
        <section className="mg-login__card" aria-labelledby="mg-login-title">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/behzisti-logo.png"
            alt="سازمان بهزیستی کشور"
            className="mg-login__logo"
          />

          <p className="mg-login__org">سازمان بهزیستی کشور</p>
          <h1 id="mg-login-title" className="mg-login__title">
            دستیار هوش سازمانی
          </h1>
          <p className="mg-login__hint">ورود با حساب سازمانی</p>

          {error ? (
            <div className="mg-login__error" role="alert">
              {error}
            </div>
          ) : null}

          <a className="mg-login__btn" href="/LoginSSO?prompt=login">
            ورود
          </a>
        </section>
      </div>
    </main>
  );
}
