import { Suspense } from "react";
import { MockSsoClient } from "./MockSsoClient";

export default function MockSsoPage() {
  return (
    <Suspense
      fallback={
        <main className="sso-login">
          <div className="sso-login__card">
            <p>در حال بارگذاری Mock SSO…</p>
          </div>
        </main>
      }
    >
      <MockSsoClient />
    </Suspense>
  );
}
