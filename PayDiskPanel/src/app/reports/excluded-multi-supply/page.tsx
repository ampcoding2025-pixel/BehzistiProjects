"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { ExcludedMultiSupplyPanel } from "@/components/ExcludedMultiSupplyPanel";

function ExcludedMultiSupplyBody() {
  const params = useSearchParams();
  const trId = params.get("trId") || "";
  return <ExcludedMultiSupplyPanel initialTrId={trId} />;
}

export default function ExcludedMultiSupplyReportPage() {
  return (
    <AppShell
      crumbs={[
        { label: "پنل", href: "/" },
        { label: "گزارش‌ها", href: "/reports" },
        { label: "حذف‌شدگان محل تأمین ۲" },
      ]}
    >
      <div className="space-y-4 max-w-6xl">
        <h1 className="font-[family-name:var(--font-display)] text-2xl">
          حذف‌شدگان محل تأمین ۲
        </h1>
        <Suspense fallback={<p className="text-sm text-[var(--ink-soft)]">بارگذاری…</p>}>
          <ExcludedMultiSupplyBody />
        </Suspense>
      </div>
    </AppShell>
  );
}
