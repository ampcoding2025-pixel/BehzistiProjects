"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import { Breadcrumb, type Crumb } from "./Breadcrumb";
import { HeaderNotifications, useUnreadNoteCount } from "./HeaderNotifications";
import { LoadingSpinner } from "./LoadingSpinner";
import { UserBar } from "./UserBar";

type NavIconName =
  | "txns"
  | "list"
  | "plus"
  | "reports"
  | "search"
  | "returns"
  | "moheb"
  | "settings"
  | "key"
  | "users"
  | "login"
  | "config"
  | "database"
  | "rates"
  | "thresholds"
  | "calendar"
  | "bell";

type NavChild = {
  href: string;
  label: string;
  hint: string;
  icon: NavIconName;
  /** Special soft-reset for wizard */
  wizardReset?: boolean;
};

type NavGroup = {
  id: string;
  label: string;
  hint: string;
  icon: NavIconName;
  children: NavChild[];
};

const NAV_GROUPS: NavGroup[] = [
  {
    id: "txns",
    label: "تراکنش‌ها",
    hint: "لیست و ایجاد",
    icon: "txns",
    children: [
      { href: "/", label: "لیست تراکنش‌ها", hint: "تراکنش‌های تاییدشده", icon: "list" },
      {
        href: "/request/new",
        label: "تراکنش جدید",
        hint: "ویزارد یارانه",
        icon: "plus",
        wizardReset: true,
      },
      {
        href: "/notifications",
        label: "اعلان‌ها",
        hint: "تغییر مرحله تراکنش‌های واگذارشده",
        icon: "bell",
      },
    ],
  },
  {
    id: "reports",
    label: "گزارش‌ها",
    hint: "مغایرت شبا و برگشتی",
    icon: "reports",
    children: [
      {
        href: "/reports",
        label: "گزارش گیری",
        hint: "جدول افراد و فیلتر ستون‌ها",
        icon: "search",
      },
      {
        href: "/mostamari/returns",
        label: "برگشتی‌ها",
        hint: "برگشتی بانک مستمری",
        icon: "returns",
      },
      {
        href: "/reports/moheb-returns",
        label: "برگشتی محب",
        hint: "خطاهای محب، تراکنش و رفع",
        icon: "moheb",
      },
      {
        href: "/reports/sheba-preprocess",
        label: "پیش‌پردازش شبا",
        hint: "ایراد ورود داده، تراکنش و رفع",
        icon: "search",
      },
      {
        href: "/reports/sayah-mismatch",
        label: "مغایرت سیاح",
        hint: "یافته‌های سیاح، تراکنش و رفع",
        icon: "search",
      },
      {
        href: "/reports/excluded-multi-supply",
        label: "حذف‌شدگان محل تأمین ۲",
        hint: "افراد ۳۷، ۴۰ و ۴۳ کنارگذاشته‌شده",
        icon: "returns",
      },
      {
        href: "/reports/multi-supply",
        label: "افراد چند محل تأمین",
        hint: "محل تأمین و پرداخت‌ها",
        icon: "search",
      },
    ],
  },
  {
    id: "settings",
    label: "تنظیمات",
    hint: "دسترسی و دیتابیس",
    icon: "settings",
    children: [
      {
        href: "/settings/access",
        label: "اعطای دسترسی",
        hint: "کاربر و نوع تراکنش",
        icon: "key",
      },
      {
        href: "/settings/users",
        label: "فهرست کاربران",
        hint: "دسترسی‌های ذخیره‌شده",
        icon: "users",
      },
      {
        href: "/settings/login-audit",
        label: "ردیابی ورود",
        hint: "IP و دستگاه کاربران",
        icon: "login",
      },
      {
        href: "/settings/app-config",
        label: "پیکربندی برنامه",
        hint: "کاربران و اسرار در SQL",
        icon: "config",
      },
      {
        href: "/settings/db",
        label: "تنظیمات دیتابیس",
        hint: "اتصال فعال",
        icon: "database",
      },
      {
        href: "/settings/mostamari-rates",
        label: "مبالغ مستمری",
        hint: "مبالغ سالانه و سقف استان",
        icon: "rates",
      },
      {
        href: "/settings/yarane-thresholds",
        label: "مبالغ یارانه",
        hint: "سقف و کف محل تأمین (فقط مشاهده)",
        icon: "thresholds",
      },
      {
        href: "/settings/yarane-schedule",
        label: "زمان‌بندی یارانه",
        hint: "آخرین تراکنش اصلی و تاریخ شروع بعدی",
        icon: "calendar",
      },
    ],
  },
];

function childActive(href: string, pathname: string) {
  if (href === "/") return pathname === "/";
  if (href === "/request/new") return pathname === "/request/new";
  // Exact match only. Prefix matching made /reports stay active on /reports/moheb-returns.
  return pathname === href;
}

function NavIcon({ name }: { name: NavIconName }) {
  const common = {
    width: 18,
    height: 18,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  switch (name) {
    case "txns":
      return (
        <svg {...common}>
          <rect x="4" y="4" width="16" height="16" rx="2" />
          <path d="M8 9h8M8 13h8M8 17h5" />
        </svg>
      );
    case "list":
      return (
        <svg {...common}>
          <path d="M8 7h12M8 12h12M8 17h12" />
          <path d="M4 7h.01M4 12h.01M4 17h.01" />
        </svg>
      );
    case "plus":
      return (
        <svg {...common}>
          <path d="M12 5v14M5 12h14" />
        </svg>
      );
    case "reports":
      return (
        <svg {...common}>
          <path d="M4 19V5M4 19h16" />
          <path d="M8 15v-4M12 15V8M16 15v-6" />
        </svg>
      );
    case "search":
      return (
        <svg {...common}>
          <circle cx="11" cy="11" r="6" />
          <path d="M20 20l-3.5-3.5" />
        </svg>
      );
    case "returns":
      return (
        <svg {...common}>
          <path d="M9 7H5v4" />
          <path d="M5 11a7 7 0 1 0 2-5" />
        </svg>
      );
    case "moheb":
      return (
        <svg {...common}>
          <path d="M12 4 3.5 19h17L12 4Z" />
          <path d="M12 10v4M12 16.5h.01" />
        </svg>
      );
    case "settings":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="3" />
          <path d="M12 3.5v2.2M12 18.3v2.2M4.8 7.2l1.6 1.6M17.6 15.2l1.6 1.6M3.5 12h2.2M18.3 12h2.2M4.8 16.8l1.6-1.6M17.6 8.8l1.6-1.6" />
        </svg>
      );
    case "key":
      return (
        <svg {...common}>
          <circle cx="8" cy="12" r="3.2" />
          <path d="M11 12h9M17 12v3M20 12v2" />
        </svg>
      );
    case "users":
      return (
        <svg {...common}>
          <circle cx="9" cy="8" r="3" />
          <path d="M3.5 19c.6-3 2.7-4.5 5.5-4.5S14 16 14.5 19" />
          <circle cx="17" cy="9" r="2.2" />
          <path d="M16 14.6c2 .3 3.4 1.5 4 3.4" />
        </svg>
      );
    case "login":
      return (
        <svg {...common}>
          <path d="M10 7V5a2 2 0 0 1 2-2h7v18h-7a2 2 0 0 1-2-2v-2" />
          <path d="M3 12h11M11 8l4 4-4 4" />
        </svg>
      );
    case "config":
      return (
        <svg {...common}>
          <path d="M4 7h10M18 7h2M4 17h2M10 17h10" />
          <circle cx="16" cy="7" r="2" />
          <circle cx="8" cy="17" r="2" />
        </svg>
      );
    case "database":
      return (
        <svg {...common}>
          <ellipse cx="12" cy="6" rx="7" ry="2.5" />
          <path d="M5 6v6c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V6" />
          <path d="M5 12v6c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5v-6" />
        </svg>
      );
    case "rates":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8" />
          <path d="M12 7v10M9.5 9.5c.6-1 1.6-1.5 2.5-1.5 1.4 0 2.5.8 2.5 2s-1.1 2-2.5 2-2.5.8-2.5 2 1.1 2 2.5 2c.9 0 1.9-.5 2.5-1.5" />
        </svg>
      );
    case "thresholds":
      return (
        <svg {...common}>
          <path d="M5 19V9M10 19V5M15 19v-7M20 19V8" />
        </svg>
      );
    case "calendar":
      return (
        <svg {...common}>
          <rect x="4" y="5" width="16" height="15" rx="2" />
          <path d="M8 3v4M16 3v4M4 10h16" />
        </svg>
      );
    case "bell":
      return (
        <svg {...common}>
          <path d="M6 9a6 6 0 1 1 12 0c0 4 1.5 5.5 1.5 5.5H4.5S6 13 6 9" />
          <path d="M10 18a2 2 0 0 0 4 0" />
        </svg>
      );
  }
}

function Chevron({ open }: { open: boolean }) {
  // Base glyph points down (▼). Collapsed = down; expanded = up.
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      className={`shrink-0 transition-transform duration-200 ${open ? "rotate-180" : ""}`}
      aria-hidden
    >
      <path
        d="M6 9l6 6 6-6"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

type NavAccess = { canSeeTxns: boolean; canSeeSettings: boolean };
/** Survives AppShell remounts between pages (each page wraps its own shell). */
let navAccessCache: NavAccess | null = null;
const SIDEBAR_KEY = "paydisk.sidebar.collapsed";
let sidebarCollapsedCache = false;

function readSidebarCollapsed() {
  if (typeof window === "undefined") return sidebarCollapsedCache;
  try {
    sidebarCollapsedCache = window.localStorage.getItem(SIDEBAR_KEY) === "1";
  } catch {
    /* ignore quota / private mode */
  }
  return sidebarCollapsedCache;
}

function writeSidebarCollapsed(next: boolean) {
  sidebarCollapsedCache = next;
  try {
    window.localStorage.setItem(SIDEBAR_KEY, next ? "1" : "0");
  } catch {
    /* ignore quota / private mode */
  }
}

function SidebarToggle({
  collapsed,
  onToggle,
}: {
  collapsed: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className="sidebar-toggle"
      onClick={onToggle}
      aria-expanded={!collapsed}
      aria-label={collapsed ? "باز کردن نوار کناری" : "جمع کردن نوار کناری"}
      title={collapsed ? "باز کردن نوار کناری" : "جمع کردن نوار کناری"}
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
        <path
          d={collapsed ? "M15 6l-6 6 6 6" : "M9 6l6 6-6 6"}
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

function defaultOpenIds(): Record<string, boolean> {
  return { txns: true, reports: false, settings: false };
}

function WizardChildLink({
  href,
  className,
  title,
  children,
}: {
  href: string;
  className: string;
  title?: string;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();

  return (
    <Link
      href={href}
      className={className}
      title={title}
      aria-label={title}
      onClick={(e) => {
        if (pathname === "/request/new") {
          e.preventDefault();
          if (searchParams.get("trId")) {
            router.replace("/request/new");
          } else {
            router.refresh();
            window.location.assign("/request/new");
          }
        }
      }}
    >
      {children}
    </Link>
  );
}

function SideNav({
  collapsed,
  onExpandGroup,
}: {
  collapsed: boolean;
  onExpandGroup: (groupId: string) => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [navReady, setNavReady] = useState(() => navAccessCache !== null);
  const [canSeeTxns, setCanSeeTxns] = useState(
    () => navAccessCache?.canSeeTxns ?? false,
  );
  const [canSeeSettingsNav, setCanSeeSettingsNav] = useState(
    () => navAccessCache?.canSeeSettings ?? false,
  );
  const [openIds, setOpenIds] = useState<Record<string, boolean>>(defaultOpenIds);
  const unreadNotes = useUnreadNoteCount();

  useEffect(() => {
    let cancelled = false;
    const ac = new AbortController();
    const timer = window.setTimeout(() => ac.abort(), 5000);
    fetch("/api/auth/me", { signal: ac.signal })
      .then((r) => r.json())
      .then((d) => {
        if (cancelled || !d?.ok) {
          if (!cancelled) setNavReady(true);
          return;
        }
        const next: NavAccess = {
          canSeeTxns: !!d.access?.canSeeTransactions,
          canSeeSettings: !!d.access?.canSeeSettings,
        };
        navAccessCache = next;
        setCanSeeTxns(next.canSeeTxns);
        setCanSeeSettingsNav(next.canSeeSettings);
        setNavReady(true);
      })
      .catch(() => {
        // On timeout/network: show admin-style nav if cache empty so UI isn't stuck.
        if (!cancelled) {
          if (!navAccessCache) {
            setCanSeeTxns(true);
            setCanSeeSettingsNav(true);
          }
          setNavReady(true);
        }
      })
      .finally(() => {
        window.clearTimeout(timer);
      });
    return () => {
      cancelled = true;
      ac.abort();
      window.clearTimeout(timer);
    };
  }, []);

  const visibleGroups = useMemo(
    () =>
      NAV_GROUPS.filter((g) => {
        if (g.id === "settings") return canSeeSettingsNav;
        if (g.id === "txns" || g.id === "reports") return canSeeTxns;
        return false;
      }),
    [canSeeSettingsNav, canSeeTxns],
  );

  useEffect(() => {
    const group = visibleGroups.find((item) =>
      item.children.some((child) => childActive(child.href, pathname)),
    );
    if (!group) return;
    setOpenIds((prev) => (prev[group.id] ? prev : { ...prev, [group.id]: true }));
  }, [pathname, visibleGroups]);

  useEffect(() => {
    if (!navReady) return;
    const onSettings = pathname.startsWith("/settings");
    const onTxns =
      pathname === "/" ||
      pathname.startsWith("/request") ||
      pathname.startsWith("/transactions") ||
      pathname.startsWith("/reports") ||
      pathname.startsWith("/mostamari/returns");
    if (onSettings && !canSeeSettingsNav) {
      router.replace("/");
      return;
    }
    if (onTxns && !canSeeTxns && canSeeSettingsNav) {
      router.replace("/settings/access");
    }
  }, [navReady, pathname, canSeeSettingsNav, canSeeTxns, router]);

  function toggle(id: string) {
    if (collapsed) {
      onExpandGroup(id);
      setOpenIds((prev) => ({ ...prev, [id]: true }));
      return;
    }
    setOpenIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  if (!navReady) {
    return (
      <nav className="p-3">
        <LoadingSpinner label="بارگذاری منو…" size="sm" />
      </nav>
    );
  }

  if (visibleGroups.length === 0) {
    return (
      <nav className="p-3">
        <div className="rounded-xl bg-[#fff1db] text-[#a15c00] px-3 py-2 text-xs leading-6">
          برای این حساب منوی تراکنش یا تنظیمات فعال نیست. با ادمین برای اعطای دسترسی هماهنگ کنید.
        </div>
      </nav>
    );
  }

  return (
    <nav className={`side-nav p-3 flex lg:flex-col gap-1 overflow-x-auto lg:overflow-x-hidden lg:overflow-y-auto lg:flex-1 lg:min-h-0 ${collapsed ? "side-nav--collapsed" : ""}`}>
      {visibleGroups.map((group) => {
        const open = collapsed || !!openIds[group.id];
        const sectionOn = group.children.some((child) =>
          childActive(child.href, pathname),
        );

        return (
          <div key={group.id} className={collapsed ? "min-w-0" : "min-w-[10rem]"}>
            <button
              type="button"
              className={`w-full flex items-center gap-2 rounded-xl px-3 py-2.5 text-right transition-colors ${
                sectionOn ? "bg-[#e8f6f4] text-[var(--brand-deep)]" : "hover:bg-[var(--paper-2)]"
              } ${collapsed ? "justify-center px-1" : "justify-between"}`}
              aria-expanded={open}
              aria-label={group.label}
              title={group.label}
              onClick={() => toggle(group.id)}
            >
              <span className={`flex items-center gap-2 min-w-0 ${collapsed ? "" : "flex-1"}`}>
                <span className="shrink-0">
                  <NavIcon name={group.icon} />
                </span>
                {collapsed ? null : (
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold">{group.label}</span>
                    <span className="block text-[11px] text-[var(--ink-soft)]">{group.hint}</span>
                  </span>
                )}
              </span>
              {collapsed ? null : <Chevron open={!!openIds[group.id]} />}
            </button>

            {open ? (
              <div
                className={
                  collapsed
                    ? "mt-0.5 mb-1 space-y-0.5"
                    : "mt-0.5 mb-1 ms-2 space-y-0.5 border-r border-[var(--line)] pr-2"
                }
              >
                {group.children.map((child) => {
                  const active = childActive(child.href, pathname);
                  const className = `rounded-lg transition-colors ${
                    collapsed
                      ? "flex items-center justify-center px-1 py-2"
                      : "flex items-center gap-2 px-2.5 py-1.5"
                  } ${active ? "bg-[#e8f6f4] text-[var(--brand-deep)]" : "hover:bg-[var(--paper-2)]"}`;
                  const body = collapsed ? (
                    <NavIcon name={child.icon} />
                  ) : (
                    <>
                      <span className="shrink-0">
                        <NavIcon name={child.icon} />
                      </span>
                      <span className="min-w-0">
                        <span className={`block text-xs ${active ? "font-semibold" : "font-medium"}`}>
                          {child.label}
                          {child.href === "/notifications" && unreadNotes > 0
                            ? ` · ${unreadNotes.toLocaleString("fa-IR")}`
                            : ""}
                        </span>
                        <span className="block text-[10px] text-[var(--ink-soft)] leading-4">
                          {child.hint}
                        </span>
                      </span>
                    </>
                  );

                  if (child.wizardReset) {
                    return (
                      <Suspense
                        key={child.href}
                        fallback={
                          <Link
                            href={child.href}
                            className={className}
                            title={child.label}
                            aria-label={child.label}
                          >
                            {body}
                          </Link>
                        }
                      >
                        <WizardChildLink
                          href={child.href}
                          className={className}
                          title={child.label}
                        >
                          {body}
                        </WizardChildLink>
                      </Suspense>
                    );
                  }

                  return (
                    <Link
                      key={child.href}
                      href={child.href}
                      className={className}
                      title={child.label}
                      aria-label={child.label}
                    >
                      {body}
                    </Link>
                  );
                })}
              </div>
            ) : null}
          </div>
        );
      })}
    </nav>
  );
}

export function AppShell({
  children,
  crumbs,
  /** @deprecated use crumbs — kept as last breadcrumb label if crumbs omitted */
  title,
}: {
  children: React.ReactNode;
  crumbs?: Crumb[];
  title?: string;
}) {
  const trail: Crumb[] =
    crumbs && crumbs.length
      ? crumbs
      : title
        ? [{ label: "پنل", href: "/" }, { label: title }]
        : [{ label: "پنل", href: "/" }];
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    setCollapsed(readSidebarCollapsed());
  }, []);

  function setSidebarCollapsed(next: boolean) {
    writeSidebarCollapsed(next);
    setCollapsed(next);
  }

  return (
    <div className="min-h-screen lg:flex">
      <aside
        className={`lg:fixed lg:top-0 lg:right-0 lg:bottom-0 lg:h-screen shrink-0 border-b lg:border-b-0 lg:border-l border-[var(--line)] bg-white/90 backdrop-blur z-20 flex flex-col ${
          collapsed ? "lg:w-[4.5rem]" : "lg:w-64"
        }`}
      >
        <div className={`border-b border-[var(--line)] shrink-0 ${collapsed ? "px-2 py-3" : "px-4 py-4"}`}>
          <div className="flex flex-col items-center gap-2 text-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/behzisti-logo.png"
              alt="سازمان بهزیستی کشور"
              className={`w-auto shrink-0 ${collapsed ? "h-9" : "h-14"}`}
            />
            {collapsed ? null : (
              <div>
                <div className="text-lg font-semibold leading-none">پنل دیسکت پرداخت</div>
                <div className="text-[11px] text-[var(--ink-soft)] mt-1">
                  سازمان بهزیستی · ستاد
                </div>
              </div>
            )}
            <SidebarToggle
              collapsed={collapsed}
              onToggle={() => setSidebarCollapsed(!collapsed)}
            />
          </div>
        </div>
        <SideNav
          collapsed={collapsed}
          onExpandGroup={() => setSidebarCollapsed(false)}
        />
      </aside>

      <div className={`flex-1 min-w-0 ${collapsed ? "lg:mr-[4.5rem]" : "lg:mr-64"}`}>
        <header className="border-b border-[var(--line)] bg-white/70 backdrop-blur sticky top-0 z-10">
          <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <Breadcrumb items={trail} />
            <div className="flex items-center gap-2 flex-wrap justify-end">
              <HeaderNotifications />
              <UserBar />
            </div>
          </div>
        </header>

        <main className="px-3 sm:px-4 py-5 sm:py-6 w-full max-w-[1600px]">
          {children}
        </main>
      </div>
    </div>
  );
}
