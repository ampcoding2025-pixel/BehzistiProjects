"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

type MeUser = {
  displayName: string;
};

/** Shared header for non-agent pages (e.g. /chat). Agent workspace uses AgentTopBar. */
export function AppHeader() {
  const pathname = usePathname();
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
  }, [pathname]);

  return (
    <header className="topbar">
      <Link href="/overview" className="brand" aria-label="دستیار هوش سازمانی">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/behzisti-logo.png" alt="" />
        <div>
          <h1>دستیار هوش سازمانی</h1>
          <p>سازمان بهزیستی کشور</p>
        </div>
      </Link>
      <nav className="nav-links" aria-label="ناوبری">
        <Link href="/overview" className={pathname === "/overview" || pathname === "/" ? "active" : ""}>
          نمای کلی
        </Link>
        <Link href="/knowledge" className={pathname === "/knowledge" ? "active" : ""}>
          دانش
        </Link>
        <Link
          href="/knowledge"
          className={pathname === "/knowledge" || pathname === "/chat" ? "active" : ""}
        >
          گفتگو
        </Link>
        <Link href="/agent" className={pathname === "/agent" ? "active" : ""}>
          کارشناس
        </Link>
        {user ? (
          <div className="nav-account">
            <span className="nav-account__icon" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                <path
                  d="M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9Z"
                  stroke="currentColor"
                  strokeWidth="1.7"
                />
                <path
                  d="M4.5 20.2c1.7-3.2 4.4-4.8 7.5-4.8s5.8 1.6 7.5 4.8"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                />
              </svg>
            </span>
            <span className="nav-user" title={user.displayName}>
              {user.displayName}
            </span>
            <a href="/api/auth/logout">خروج</a>
          </div>
        ) : (
          <Link href="/login">ورود</Link>
        )}
      </nav>
    </header>
  );
}
