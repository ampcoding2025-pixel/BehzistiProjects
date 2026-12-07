"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

function PendingInner() {
  const router = useRouter();
  const params = useSearchParams();
  const rejectedParam = params.get("rejected") === "1";
  const [name, setName] = useState("");
  const [deptLabel, setDeptLabel] = useState<string | null>(null);
  const [reason, setReason] = useState<string | null>(null);
  const [rejected, setRejected] = useState(rejectedParam);

  useEffect(() => {
    let timer = 0;
    async function poll() {
      try {
        const res = await fetch("/api/me", { cache: "no-store" });
        const data = await res.json();
        if (!res.ok) return;
        setName(data.user?.displayName || data.directory?.displayName || "");
        const deptId =
          data.directory?.departmentId || data.directory?.requestedDepartmentId;
        const dept = (data.departments || []).find(
          (d: { id: string; name: string }) => d.id === deptId,
        );
        setDeptLabel(dept?.name || null);
        setReason(data.directory?.rejectedReason || null);
        setRejected(Boolean(data.isRejected));
        if (data.bypassed || data.isApproved) {
          router.replace("/overview"); // My workspace
          return;
        }
        if (data.needsOnboarding) {
          router.replace("/onboarding");
          return;
        }
      } catch {
        /* ignore transient */
      }
    }
    void poll();
    timer = window.setInterval(() => void poll(), 8000);
    return () => window.clearInterval(timer);
  }, [router]);

  return (
    <main className="mg-login" dir="rtl">
      <div className="mg-login__shell">
        <section className="mg-login__card" aria-labelledby="pending-title">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/behzisti-logo.png"
            alt="سازمان بهزیستی کشور"
            className="mg-login__logo"
          />
          <p className="mg-login__org">سازمان بهزیستی کشور</p>
          <h1 id="pending-title" className="mg-login__title">
            {rejected || reason ? "دسترسی رد شد" : "در انتظار تأیید"}
          </h1>
          <p className="mg-login__hint">
            {rejected || reason
              ? `${name ? `${name}، ` : ""}درخواست شما رد شده است.${
                  reason ? ` دلیل: ${reason}` : ""
                }`
              : `${name ? `${name}، ` : ""}درخواست شما ثبت شد${
                  deptLabel ? ` برای اداره «${deptLabel}»` : ""
                }. پس از تأیید مدیر سیستم و تخصیص نقش می‌توانید وارد شوید.`}
          </p>
          <p className="pending-note">
            این صفحه هر چند ثانیه وضعیت را بررسی می‌کند.
          </p>
          <a className="mg-login__btn" href="/api/auth/logout">
            خروج
          </a>
        </section>
      </div>
    </main>
  );
}

export function PendingApprovalClient() {
  return (
    <Suspense
      fallback={
        <main className="mg-login" dir="rtl">
          <div className="mg-login__shell">
            <p>…</p>
          </div>
        </main>
      }
    >
      <PendingInner />
    </Suspense>
  );
}
