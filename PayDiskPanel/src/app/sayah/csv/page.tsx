import { AppShell } from "@/components/AppShell";
import { SayahCsvMatchPanel } from "@/components/SayahCsvMatchPanel";

export const dynamic = "force-dynamic";

export default function SayahCsvPage() {
  return (
    <AppShell
      crumbs={[
        { label: "پنل", href: "/" },
        { label: "تطبیق سیاح CSV" },
      ]}
    >
      <SayahCsvMatchPanel />
    </AppShell>
  );
}
