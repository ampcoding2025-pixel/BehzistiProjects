"use client";

import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { BankReturnPanel } from "@/components/BankReturnPanel";

export default function MostamariReturnsPage() {
  return (
    <AppShell
      crumbs={[
        { label: "پنل", href: "/" },
        { label: "مستمری", href: "/?family=mostamari" },
        { label: "برگشتی‌ها" },
      ]}
    >
      <div className="space-y-4 max-w-6xl">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="font-[family-name:var(--font-display)] text-2xl">
            برگشتی‌های مستمری (بانک)
          </h1>
          <Link href="/?family=mostamari" className="btn btn-ghost">
            بازگشت به فهرست
          </Link>
        </div>

        <BankReturnPanel />
      </div>
    </AppShell>
  );
}
