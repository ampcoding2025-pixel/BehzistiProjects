import { AppShell } from "@/components/AppShell";
import { YaraneSchedulePanel } from "@/components/YaraneSchedulePanel";

export default function YaraneScheduleSettingsPage() {
  return (
    <AppShell
      crumbs={[
        { label: "پنل", href: "/" },
        { label: "تنظیمات", href: "/settings/access" },
        { label: "زمان‌بندی یارانه" },
      ]}
    >
      <div className="space-y-4">
        <h1 className="font-[family-name:var(--font-display)] text-2xl">
          تراکنش‌های دوره
        </h1>
        <YaraneSchedulePanel />
      </div>
    </AppShell>
  );
}
