"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { GettingStarted } from "@/components/GettingStarted";
import { ROLE_LABELS_FA } from "@/lib/roles";
import type { AgentRole } from "@/lib/types";

const GS_PAGE = {
  publicHeader: true,
  hideHero: true,
} as const;

function PendingInner() {
  const params = useSearchParams();
  const rejectedParam = params.get("rejected") === "1";
  const [name, setName] = useState("");
  const [deptLabel, setDeptLabel] = useState<string | null>(null);
  const [roleLabel, setRoleLabel] = useState<string | null>(null);
  const [reason, setReason] = useState<string | null>(null);
  const [rejected, setRejected] = useState(rejectedParam);
  const [approved, setApproved] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let timer = 0;
    async function poll() {
      try {
        const res = await fetch("/api/me", { cache: "no-store" });
        const raw = await res.text();
        if (!raw.trim()) return;
        const data = JSON.parse(raw) as {
          ok?: boolean;
          bypassed?: boolean;
          isApproved?: boolean;
          isRejected?: boolean;
          needsOnboarding?: boolean;
          user?: { displayName?: string };
          directory?: {
            displayName?: string;
            departmentId?: string;
            requestedDepartmentId?: string;
            requestedRole?: string;
            rejectedReason?: string;
          };
          departments?: Array<{ id: string; name: string }>;
        };
        if (!res.ok) return;
        setName(data.user?.displayName || data.directory?.displayName || "");
        const deptId =
          data.directory?.departmentId || data.directory?.requestedDepartmentId;
        const dept = (data.departments || []).find((d) => d.id === deptId);
        setDeptLabel(dept?.name || null);
        {
          const rr = data.directory?.requestedRole as AgentRole | undefined;
          setRoleLabel(rr && ROLE_LABELS_FA[rr] ? ROLE_LABELS_FA[rr] : null);
        }
        setReason(data.directory?.rejectedReason || null);
        setRejected(Boolean(data.isRejected));
        setReady(true);

        if (data.needsOnboarding) {
          window.location.replace("/onboarding");
          return;
        }
        if (data.bypassed || data.isApproved) {
          setApproved(true);
          return;
        }
      } catch {
        /* ignore transient */
      } finally {
        setReady(true);
      }
    }
    void poll();
    timer = window.setInterval(() => void poll(), 8000);
    return () => window.clearInterval(timer);
  }, []);

  if (!ready) {
    return (
      <GettingStarted
        {...GS_PAGE}
        current="approval"
        footer={
          <p className="gs-status__hint">در حال بررسی وضعیت…</p>
        }
      />
    );
  }

  if (approved) {
    return (
      <GettingStarted
        {...GS_PAGE}
        current="chat"
        footer={
          <div className="onboard-actions">
            <div className="gs-status">
              <p className="gs-status__title">
                {name ? `${name}، دسترسی تأیید شد` : "دسترسی تأیید شد"}
              </p>
              <p className="gs-status__hint">
                ابتدا اسناد مشترک (بر اساس حوزه، سطح سازمانی، نقش و تیم) را ببینید
                یا فایل بارگذاری کنید؛ سپس گفتگو را شروع کنید.
              </p>
            </div>
            <a href="/knowledge" className="mg-login__btn">
              مشاهده و بارگذاری دانش
            </a>
            <a href="/playground" className="onboard-skip">
              شروع گفتگو در پلی‌گراند
            </a>
          </div>
        }
      />
    );
  }

  if (rejected || reason) {
    return (
      <GettingStarted
        {...GS_PAGE}
        current="approval"
        footer={
          <div className="onboard-actions">
            <div className="gs-status">
              <p className="gs-status__title">دسترسی رد شد</p>
              <p className="gs-status__hint">
                {name ? `${name}، ` : ""}درخواست شما رد شده است.
                {reason ? ` دلیل: ${reason}` : ""}
              </p>
            </div>
            <a className="mg-login__btn" href="/api/auth/logout">
              خروج
            </a>
          </div>
        }
      />
    );
  }

  return (
    <GettingStarted
      {...GS_PAGE}
      current="approval"
      footer={
        <div className="onboard-actions">
          <div className="gs-status">
            <p className="gs-status__hint">
              درخواست شما ثبت شد
              {roleLabel ? ` با نقش «${roleLabel}»` : ""}
              {deptLabel ? ` برای اداره «${deptLabel}»` : ""}. پس از
              راستی‌آزمایی، مرحله آخر (شروع گفتگو) فعال می‌شود.
            </p>
          </div>
          <a className="mg-login__btn" href="/api/auth/logout">
            خروج
          </a>
        </div>
      }
    />
  );
}

export function PendingApprovalClient() {
  return (
    <Suspense
      fallback={
        <GettingStarted
          {...GS_PAGE}
          current="approval"
          footer={<p className="gs-status__hint">…</p>}
        />
      }
    >
      <PendingInner />
    </Suspense>
  );
}
