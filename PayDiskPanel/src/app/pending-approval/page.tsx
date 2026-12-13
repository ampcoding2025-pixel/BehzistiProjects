"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { LoadingSpinner } from "@/components/LoadingSpinner";

export default function PendingApprovalPage() {
  const router = useRouter();
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function check() {
      try {
        const res = await fetch("/api/auth/me", { cache: "no-store" });
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (res.status === 403 || (!res.ok && data.rejected)) {
          router.replace("/login");
          return;
        }
        if (!res.ok || !data.ok) {
          router.replace("/login");
          return;
        }
        if (data.user?.accessStatus !== "pending") {
          router.replace("/");
          router.refresh();
          return;
        }
        setDisplayName(data.user.displayName || data.user.username || "");
        setUsername(data.user.username || "");
      } catch {
        if (!cancelled) router.replace("/login");
      }
    }

    void check();
    const id = window.setInterval(() => void check(), 8000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [router]);

  async function logout() {
    setBusy(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      /* ignore */
    }
    router.replace("/login");
    router.refresh();
  }

  return (
    <div className="min-h-screen grid place-items-center px-4">
      <div className="w-full max-w-lg panel p-6 space-y-4 text-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/behzisti-logo.png"
          alt="سازمان بهزیستی کشور"
          className="h-14 w-auto mx-auto"
        />
        <h1 className="text-xl font-semibold">در انتظار تأیید ادمین</h1>
        <p className="text-sm text-[var(--ink-soft)] leading-7">
          {displayName || username ? (
            <>
              حساب <strong>{displayName || username}</strong> وارد شده است، اما
              هنوز ثبت‌نام یا دسترسی شما تأیید نشده. لطفاً منتظر تأیید ادمین
              بمانید.
            </>
          ) : (
            "در حال بررسی وضعیت حساب…"
          )}
        </p>
        <p className="text-xs text-[var(--ink-soft)] leading-6">
          پس از تأیید، فقط به صفحات و امکاناتی که ادمین به شما داده باشد دسترسی
          خواهید داشت. این صفحه هر چند ثانیه وضعیت را بررسی می‌کند.
        </p>
        <button
          type="button"
          className="btn btn-ghost"
          disabled={busy}
          onClick={() => void logout()}
        >
          {busy ? <LoadingSpinner size="sm" inline /> : null}
          خروج
        </button>
      </div>
    </div>
  );
}
