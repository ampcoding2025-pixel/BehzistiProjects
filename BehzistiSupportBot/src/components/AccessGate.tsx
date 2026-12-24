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

/** Auth/onboarding routes always allowed while signed in. */
const AUTH_FLOW_PATHS = new Set([
  "/onboarding",
  "/pending-approval",
  "/LoginSSO",
  "/VerifySSO",
  "/MockSSO",
  "/dolatman-resume",
]);

/**
 * Public marketing pages — pending users may browse these freely.
 * Protected app routes still redirect to onboarding / pending-approval.
 */
const PUBLIC_BROWSE_PATHS = new Set(["/login", "/guide"]);

function isOpenPath(pathname: string): boolean {
  return AUTH_FLOW_PATHS.has(pathname) || PUBLIC_BROWSE_PATHS.has(pathname);
}

/**
 * Client gate: SSO users must finish optional department onboarding
 * and wait for admin approval before using the app.
 * Public pages stay reachable while waiting for access.
 */
export function AccessGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || "/";
  const router = useRouter();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function run() {
      if (isOpenPath(pathname)) {
        setReady(true);
        return;
      }
      try {
        const res = await fetch("/api/me?lite=1", { cache: "no-store" });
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

  if (!ready && !isOpenPath(pathname)) {
    return (
      <div className="access-gate-loading" dir="rtl">
        <p>در حال بررسی دسترسی…</p>
      </div>
    );
  }

  return <>{children}</>;
}
