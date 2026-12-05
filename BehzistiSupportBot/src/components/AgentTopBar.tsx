"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type MeUser = {
  displayName: string;
  nationalCode?: string;
};

type Props = {
  appName: string;
  orgLabel: string;
  logoutLabel: string;
  loginLabel: string;
  accountLabel: string;
};

export function AgentTopBar({
  appName,
  orgLabel,
  logoutLabel,
  loginLabel,
  accountLabel,
}: Props) {
  const [user, setUser] = useState<MeUser | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/me", { credentials: "include", cache: "no-store" })
      .then((r) => r.json())
      .then((data: { authenticated?: boolean; user?: MeUser | null }) => {
        if (!cancelled) setUser(data.authenticated ? data.user ?? null : null);
      })
      .catch(() => {
        if (!cancelled) setUser(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const initials = (user?.displayName || "?")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join("");

  return (
    <header className="kn-topbar" role="banner">
      <Link href="/overview" className="kn-topbar__brand" aria-label={appName}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/behzisti-logo.png" alt="" className="kn-topbar__logo" />
        <span className="kn-topbar__titles">
          <span className="kn-topbar__app">{appName}</span>
          <span className="kn-topbar__org">{orgLabel}</span>
        </span>
      </Link>

      <div className="kn-topbar__actions">
        {user ? (
          <div className="kn-topbar__user" aria-label={accountLabel}>
            <span className="kn-topbar__account" title={accountLabel} aria-hidden="true">
              <span className="kn-topbar__account-icon">{initials}</span>
            </span>
            <span className="kn-topbar__user-name" title={user.displayName}>
              {user.displayName}
            </span>
            <a className="kn-topbar__logout" href="/api/auth/logout">
              {logoutLabel}
            </a>
          </div>
        ) : (
          <Link className="kn-topbar__login" href="/login">
            {loginLabel}
          </Link>
        )}
      </div>
    </header>
  );
}
