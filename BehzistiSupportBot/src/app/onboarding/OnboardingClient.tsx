"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

type Dept = { id: string; name: string };

export function OnboardingClient() {
  const router = useRouter();
  const [departments, setDepartments] = useState<Dept[]>([]);
  const [departmentId, setDepartmentId] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const res = await fetch("/api/me", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "load_failed");
        return;
      }
      if (data.bypassed || data.isApproved) {
        router.replace("/overview"); // My workspace
        return;
      }
      if (data.needsApproval || data.isRejected) {
        router.replace(
          data.isRejected ? "/pending-approval?rejected=1" : "/pending-approval",
        );
        return;
      }
      setDisplayName(data.user?.displayName || data.directory?.displayName || "");
      setDepartments((data.departments || []) as Dept[]);
      setDepartmentId(data.directory?.requestedDepartmentId || "");
    })().catch((e: unknown) =>
      setError(e instanceof Error ? e.message : "load_failed"),
    );
  }, [router]);

  async function submit(skipDept: boolean) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          departmentId: skipDept ? null : departmentId || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "onboarding_failed");
      router.replace(data.next || "/pending-approval");
    } catch (e) {
      setError(e instanceof Error ? e.message : "onboarding_failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mg-login" dir="rtl">
      <div className="mg-login__shell">
        <section className="mg-login__card" aria-labelledby="onboard-title">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/behzisti-logo.png"
            alt="سازمان بهزیستی کشور"
            className="mg-login__logo"
          />
          <p className="mg-login__org">سازمان بهزیستی کشور</p>
          <h1 id="onboard-title" className="mg-login__title">
            خوش آمدید{displayName ? `، ${displayName}` : ""}
          </h1>
          <p className="mg-login__hint">
            اداره خود را انتخاب کنید (اختیاری). پس از ارسال، مدیر سیستم نقش شما را
            تأیید می‌کند.
          </p>

          {error ? (
            <div className="mg-login__error" role="alert">
              {error}
            </div>
          ) : null}

          <label className="onboard-field">
            <span>اداره (اختیاری)</span>
            <select
              value={departmentId}
              onChange={(e) => setDepartmentId(e.target.value)}
              disabled={busy}
            >
              <option value="">— انتخاب نشده —</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </label>

          <div className="onboard-actions">
            <button
              type="button"
              className="mg-login__btn"
              disabled={busy}
              onClick={() => void submit(false)}
            >
              {busy ? "…" : "ادامه"}
            </button>
            <button
              type="button"
              className="onboard-skip"
              disabled={busy}
              onClick={() => void submit(true)}
            >
              رد شدن بدون اداره
            </button>
          </div>
        </section>
      </div>
    </main>
  );
}
