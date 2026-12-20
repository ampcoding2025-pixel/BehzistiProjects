"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { MohebReturnsPanel } from "@/components/MohebReturnsPanel";

function MohebReturnsBody() {
  const params = useSearchParams();
  const trId = params.get("trId") || "";
  return <MohebReturnsPanel initialTrId={trId} />;
}

export default function MohebReturnsReportPage() {
  return (
    <AppShell
      crumbs={[
        { label: "پنل", href: "/" },
        { label: "گزارش‌ها", href: "/reports" },
        { label: "برگشتی محب" },
      ]}
    >
      <div className="space-y-4 max-w-6xl">
        <h1 className="font-[family-name:var(--font-display)] text-2xl">برگشتی محب</h1>
        <Suspense fallback={<p className="text-sm text-[var(--ink-soft)]">بارگذاری…</p>}>
          <MohebReturnsBody />
        </Suspense>
      </div>
    </AppShell>
  );
}
