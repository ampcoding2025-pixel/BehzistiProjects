"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { MohebReturnStep } from "@/components/MohebReturnStep";
import { MohebReturnsPanel } from "@/components/MohebReturnsPanel";

function MohebInquiryBody() {
  const params = useSearchParams();
  const trId = Number(params.get("trId") || 0) || null;
  const family = params.get("family") === "mostamari" ? "mostamari" : "yarane";

  if (!trId) {
    return <p className="text-sm text-[var(--bad)]">شماره تراکنش مشخص نیست.</p>;
  }

  return (
    <div className="space-y-6">
      <MohebReturnStep
        family={family}
        trId={trId}
        standalone
        onPrev={() => undefined}
        onNext={() => undefined}
      />
      <section className="space-y-3">
        <h2 className="font-[family-name:var(--font-display)] text-2xl">
          گزارش مغایرت محب
        </h2>
        <p className="text-sm text-[var(--ink-soft)] leading-7">
          ردیف‌های برگشتی ذخیره‌شده همین تراکنش.
        </p>
        <MohebReturnsPanel initialTrId={String(trId)} initialFamily={family} />
      </section>
    </div>
  );
}

export default function MohebInquiryPage() {
  return (
    <AppShell
      crumbs={[
        { label: "پنل", href: "/" },
        { label: "تراکنش‌ها", href: "/" },
        { label: "استعلامات محب" },
      ]}
    >
      <div className="space-y-4">
        <h1 className="font-[family-name:var(--font-display)] text-2xl">استعلامات</h1>
        <Suspense fallback={<p className="text-sm text-[var(--ink-soft)]">بارگذاری…</p>}>
          <MohebInquiryBody />
        </Suspense>
      </div>
    </AppShell>
  );
}
