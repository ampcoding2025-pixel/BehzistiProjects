import { Suspense } from "react";
import { getSsoConfig } from "@/lib/sso/config";
import { ssoLogoutUrl } from "@/lib/sso/client";
import { LoginClient } from "./LoginClient";
import "./login.css";

export default function LoginPage() {
  const cfg = getSsoConfig();
  const idpLogoutUrl = cfg.enabled && !cfg.mock ? ssoLogoutUrl() : null;

  return (
    <Suspense
      fallback={
        <main className="mg-login" dir="rtl">
          <div className="mg-login__shell">
            <section className="mg-login__card">
              <p className="mg-login__hint">…</p>
            </section>
          </div>
        </main>
      }
    >
      <LoginClient idpLogoutUrl={idpLogoutUrl} />
    </Suspense>
  );
}
