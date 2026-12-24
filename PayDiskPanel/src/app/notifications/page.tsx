import { Suspense } from "react";
import { AppShell } from "@/components/AppShell";
import { NotificationsPanel } from "@/components/NotificationsPanel";

export default function NotificationsPage() {
  return (
    <AppShell
      crumbs={[
        { label: "پنل", href: "/" },
        { label: "اعلان‌ها" },
      ]}
    >
      <Suspense fallback={<div className="text-sm text-[var(--ink-soft)] py-6">بارگذاری…</div>}>
        <NotificationsPanel />
      </Suspense>
    </AppShell>
  );
}
