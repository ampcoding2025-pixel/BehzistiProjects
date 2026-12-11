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
        <main className="mg-login" dir="rtl" lang="fa">
          <div className="mg-login__page">
            <p className="mg-login__subtitle">در حال بارگذاری…</p>
          </div>
        </main>
      }
    >
      <LoginClient idpLogoutUrl={idpLogoutUrl} />
    </Suspense>
  );
}
