import { AgentConsole } from "@/components/AgentConsole";

export default function AgentPage() {
  return (
    <>
      <section className="hero">
        <h2>پنل کارشناس زنده</h2>
        <p>
          صف گفتگوها بر اساس اداره و تیم فیلتر می‌شود. توزیع می‌تواند دستی (پذیرش/ارجاع کارشناس)
          یا خودکار (تخصیص به کم‌مشغول‌ترین کارشناس آنلاین) باشد.
        </p>
      </section>
      <AgentConsole />
    </>
  );
}
