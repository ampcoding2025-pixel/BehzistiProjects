"use client";

import { FormEvent, Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { LoadingSpinner } from "@/components/LoadingSpinner";

/** Armaghan SPA front (see src/lib/armaghan.ts) — not the Diskette file host. */
const DEFAULT_ARMAGHAN = "http://10.1.0.10";

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [armaghanUrl, setArmaghanUrl] = useState(DEFAULT_ARMAGHAN);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/auth/login-options");
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (typeof data.armaghanLoginUrl === "string" && data.armaghanLoginUrl) {
          setArmaghanUrl(data.armaghanLoginUrl);
        }
      } catch {
        /* keep default Armaghan URL */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setError(data.message || "ورود ناموفق");
        return;
      }
      const next =
        data.pending ||
        data.registered ||
        data.user?.accessStatus === "pending"
          ? "/pending-approval"
          : params.get("next") || data.redirectTo || "/";
      router.replace(next);
      router.refresh();
    } catch {
      setError("خطای شبکه");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen grid place-items-center px-4">
      <div className="w-full max-w-md panel p-6">
        <div className="mb-6 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/behzisti-logo.png"
            alt="سازمان بهزیستی کشور"
            className="h-16 w-auto mx-auto mb-4"
          />
          <h1 className="text-2xl font-semibold">پنل دیسکت پرداخت</h1>
        </div>

        <form className="space-y-4" onSubmit={onSubmit}>
          <div className="field">
            <label htmlFor="username">نام کاربری</label>
            <input
              id="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              required
            />
          </div>
          <div className="field">
            <label htmlFor="password">رمز عبور</label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
            />
          </div>

          {error ? (
            <div className="rounded-xl bg-[#fde6e9] text-[var(--bad)] text-sm px-3 py-2">
              {error}
            </div>
          ) : null}

          <div className="space-y-3 pt-1">
            <button
              className="btn btn-primary w-full min-h-[3rem] text-base"
              disabled={busy}
              type="submit"
            >
              {busy ? <LoadingSpinner size="sm" inline /> : null}
              ورود (ارمغان ندارید؟ )
            </button>
            <a
              href={armaghanUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-ghost w-full min-h-[3rem] text-base border border-[var(--line)] inline-flex items-center justify-center"
            >
              ورود با ارمغان
            </a>
          </div>

          <p className="text-[11px] text-[var(--ink-soft)] leading-6 text-center pt-1">
            اگر قبلاً در پنل ثبت نشده باشید، با همین فرم وارد می‌شوید و حسابتان
            ثبت می‌شود؛ سپس صفحه «در انتظار تأیید ادمین» را می‌بینید.
          </p>
        </form>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={<div className="min-h-screen grid place-items-center">…</div>}
    >
      <LoginForm />
    </Suspense>
  );
}
