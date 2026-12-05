import { Suspense } from "react";
import { LoginClient } from "./LoginClient";

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <main className="sso-login">
          <div className="sso-login__card">
            <p>در حال بارگذاری…</p>
          </div>
        </main>
      }
    >
      <LoginClient />
    </Suspense>
  );
}
