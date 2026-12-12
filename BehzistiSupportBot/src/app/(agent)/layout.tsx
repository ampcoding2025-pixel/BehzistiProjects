import { KnowledgeSources } from "@/app/knowledge/KnowledgeSources";
import { SupportChatWidget } from "@/widget";
import "@/app/knowledge/knowledge.css";
import "@/app/knowledge/launch-guide.css";
import "@/app/knowledge/playground.css";

export default function AgentLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <>
      {/* Shell reads the URL; children keep Next.js routes active */}
      <KnowledgeSources />
      {children}

      <SupportChatWidget
        apiBaseUrl=""
        appId="behzisti-portal"
        position="bottom-right"
        primaryColor="#00BAD1"
        showFaqs={false}
      />
    </>
  );
}
