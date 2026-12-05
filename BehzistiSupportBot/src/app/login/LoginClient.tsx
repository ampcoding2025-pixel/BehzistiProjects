"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

type MeResponse = {
  authenticated: boolean;
  user: {
    displayName: string;
  } | null;
  sso: {
    mock: boolean;
    configured: boolean;
  };
};

export function LoginClient() {
  const params = useSearchParams();
  const error = params.get("error");
  const [me, setMe] = useState<MeResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => r.json())
      .then((data: MeResponse) => setMe(data))
      .catch(() => setMe(null))
      .finally(() => setLoading(false));
  }, []);

  return (
    <main className="sso-login">
      <div className="sso-login__card">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/behzisti-logo.png" alt="سازمان بهزیستی" className="sso-login__logo" />
        <h1>ورود سازمانی</h1>

        {error ? (
          <div className="sso-login__error" role="alert">
            {error}
          </div>
        ) : null}

        {loading ? <p>…</p> : null}

        {!loading && me?.authenticated && me.user ? (
          <div className="sso-login__actions">
            <p>
              <strong>{me.user.displayName}</strong>
            </p>
            <Link className="sso-login__btn" href="/">
              ادامه
            </Link>
            <a className="sso-login__btn sso-login__btn--ghost" href="/api/auth/logout">
              خروج
            </a>
          </div>
        ) : null}

        {!loading && !me?.authenticated ? (
          <div className="sso-login__actions">
            <a className="sso-login__btn" href="/LoginSSO">
              ورود
            </a>
          </div>
        ) : null}
      </div>
    </main>
  );
}
