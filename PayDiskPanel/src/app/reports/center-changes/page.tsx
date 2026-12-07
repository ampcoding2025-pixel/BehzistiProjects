"use client";

import { AppShell } from "@/components/AppShell";
import { CenterChangesReportPanel } from "@/components/CenterChangesReportPanel";

export default function CenterChangesReportPage() {
  return (
    <AppShell
      crumbs={[
        { label: "پنل", href: "/" },
        { label: "گزارش‌ها", href: "/reports" },
        { label: "تغییرات مراکز" },
      ]}
    >
      <CenterChangesReportPanel />
    </AppShell>
  );
}
