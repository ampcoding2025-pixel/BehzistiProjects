"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { ShebaReviewReportPanel } from "@/components/ShebaReviewReportPanel";

function ShebaPreprocessBody() {
  const params = useSearchParams();
  const trId = params.get("trId") || "";
  const family = params.get("family") || "";
  return <ShebaReviewReportPanel kind="preprocess" initialTrId={trId} initialFamily={family} />;
}

export default function ShebaPreprocessReportPage() {
  return (
    <AppShell
      crumbs={[
        { label: "پنل", href: "/" },
        { label: "گزارش‌ها", href: "/reports" },
        { label: "پیش‌پردازش شبا" },
      ]}
    >
      <div className="space-y-4 max-w-6xl">
        <h1 className="font-[family-name:var(--font-display)] text-2xl">پیش‌پردازش شبا</h1>
        <Suspense fallback={<p className="text-sm text-[var(--ink-soft)]">بارگذاری…</p>}>
          <ShebaPreprocessBody />
        </Suspense>
      </div>
    </AppShell>
  );
}
