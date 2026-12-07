"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";

type MePayload = {
  ok?: boolean;
  needsOnboarding?: boolean;
  needsApproval?: boolean;
  isApproved?: boolean;
  isRejected?: boolean;
  bypassed?: boolean;
};

const OPEN_PATHS = new Set([
  "/onboarding",
  "/pending-approval",
  "/login",
  "/LoginSSO",
  "/VerifySSO",
  "/MockSSO",
]);

/**
 * Client gate: SSO users must finish optional department onboarding
 * and wait for admin approval before using the app.
 */
export function AccessGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || "/";
  const router = useRouter();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function run() {
      if (OPEN_PATHS.has(pathname)) {
        setReady(true);
        return;
      }
      try {
        const res = await fetch("/api/me", { cache: "no-store" });
        if (!res.ok) {
          if (!cancelled) setReady(true);
          return;
        }
        const data = (await res.json()) as MePayload;
        if (cancelled) return;
        if (data.bypassed || data.isApproved) {
          setReady(true);
          return;
        }
        if (data.needsOnboarding) {
          router.replace("/onboarding");
          return;
        }
        if (data.needsApproval || data.isRejected) {
          router.replace(
            data.isRejected ? "/pending-approval?rejected=1" : "/pending-approval",
          );
          return;
        }
        setReady(true);
      } catch {
        if (!cancelled) setReady(true);
      }
    }
    void run();
    return () => {
      cancelled = true;
    };
  }, [pathname, router]);

  if (!ready && !OPEN_PATHS.has(pathname)) {
    return (
      <div className="access-gate-loading" dir="rtl">
        <p>در حال بررسی دسترسی…</p>
      </div>
    );
  }

  return <>{children}</>;
}
