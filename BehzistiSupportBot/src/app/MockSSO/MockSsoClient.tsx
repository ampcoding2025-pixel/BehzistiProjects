"use client";

import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";

const USERS = [
  { key: "manager", label: "مدیر" },
  { key: "agent", label: "کارشناس" },
];

export function MockSsoClient() {
  const params = useSearchParams();
  const state = params.get("state") || "";
  const initialUser = params.get("user") || "manager";
  const [user, setUser] = useState(initialUser);

  const callbackHref = useMemo(() => {
    if (!state) return "/login?error=missing_state";
    const q = new URLSearchParams({
      code: `mock_code_${user}`,
      state,
    });
    return `/VerifySSO?${q.toString()}`;
  }, [state, user]);

  if (!state) {
    return (
      <main className="sso-login">
        <div className="sso-login__card">
          <div className="sso-login__error">missing_state</div>
        </div>
      </main>
    );
  }

  return (
    <main className="sso-login">
      <div className="sso-login__card">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/behzisti-logo.png" alt="سازمان بهزیستی" className="sso-login__logo" />
        <h1>ورود</h1>
        <select
          id="mock-user"
          aria-label="کاربر"
          value={user}
          onChange={(e) => setUser(e.target.value)}
          style={{
            width: "100%",
            marginBottom: 14,
            padding: "10px 12px",
            borderRadius: 10,
            border: "1px solid #c9dbe3",
          }}
        >
          {USERS.map((u) => (
            <option key={u.key} value={u.key}>
              {u.label}
            </option>
          ))}
        </select>
        <a className="sso-login__btn" href={callbackHref}>
          ادامه
        </a>
      </div>
    </main>
  );
}
