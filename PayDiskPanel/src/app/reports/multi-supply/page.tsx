import { AppShell } from "@/components/AppShell";
import { MultiSupplyPeopleReportPanel } from "@/components/MultiSupplyPeopleReportPanel";

export const dynamic = "force-dynamic";

export default function MultiSupplyReportPage() {
  return (
    <AppShell
      crumbs={[
        { label: "پنل", href: "/" },
        { label: "گزارش‌ها", href: "/reports" },
        { label: "افراد چند محل تأمین" },
      ]}
    >
      <div className="space-y-4 max-w-6xl">
        <h1 className="font-[family-name:var(--font-display)] text-2xl">
          افراد چند محل تأمین
        </h1>
        <MultiSupplyPeopleReportPanel />
      </div>
    </AppShell>
  );
}
