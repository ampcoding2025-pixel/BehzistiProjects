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
      <span className="kn-topbar__spacer" aria-hidden="true" />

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
          <Link className="kn-topbar__login" href="/login" aria-label={appName}>
            {loginLabel}
          </Link>
        )}
      </div>
    </header>
  );
}
