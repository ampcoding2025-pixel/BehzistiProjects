"use client";

import { useEffect, useMemo, useState } from "react";
import type { ChatMessage, Department, SessionStatus, Team } from "@/lib/types";
import { useLocale } from "@/lib/i18n/locale";
import { AgentChatPanel, type AgentChatMessage } from "@/components/AgentChatPanel";

const STATUS_LABEL_FA: Record<SessionStatus, string> = {
  bot: "پاسخ‌گویی هوشمند",
  waiting_agent: "در انتظار کارشناس",
  with_agent: "متصل به کارشناس",
  closed: "بسته شده",
};

const STATUS_LABEL_EN: Record<SessionStatus, string> = {
  bot: "AI assistant",
  waiting_agent: "Waiting for agent",
  with_agent: "Connected to agent",
  closed: "Closed",
};

function toPanelMessages(messages: ChatMessage[]): AgentChatMessage[] {
  return messages
    .filter((m) => m.role === "user" || m.role === "assistant" || m.role === "agent")
    .map((m) => ({
      id: m.id,
      role: m.role === "user" ? "user" : "assistant",
      content: m.content,
    }));
}

export function ChatWidget() {
  const { locale, t } = useLocale();
  const fa = locale === "fa";
  const statusLabel = fa ? STATUS_LABEL_FA : STATUS_LABEL_EN;

  const [sessionId, setSessionId] = useState<string | null>(null);
  const [accessKey, setAccessKey] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [status, setStatus] = useState<SessionStatus>("bot");
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [handoffSuggested, setHandoffSuggested] = useState(false);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [departmentId, setDepartmentId] = useState("");
  const [teamId, setTeamId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [transferEnabled, setTransferEnabled] = useState(true);
  const [collectEnabled, setCollectEnabled] = useState(false);
  const [selectedModel, setSelectedModel] = useState("auto");
  const [visitor, setVisitor] = useState<{ name: string; contact: string } | null>(
    null,
  );

  const fallbackWelcome = fa
    ? "سلام، به سامانه هوشمند پاسخگویی و پشتیبانی سازمانی خوش آمدید. سؤال خود را بنویسید."
    : "Hello — welcome to organizational support. Ask your question below.";

  const teamsForDept = useMemo(
    () => (departmentId ? teams.filter((t) => t.departmentId === departmentId) : []),
    [teams, departmentId],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const seed: ChatMessage[] = [];
      try {
        const res = await fetch(`/api/skills?locale=${fa ? "fa" : "en"}`, {
          cache: "no-store",
        });
        const data = (await res.json()) as {
          enabledKeys?: string[];
          skills?: Array<{
            id?: string;
            key: string;
            enabled?: boolean;
            config?: { messageFa?: string; messageEn?: string; askNameFa?: string; askNameEn?: string };
          }>;
        };
        const enabled = new Set(
          data.enabledKeys ||
            (data.skills || []).filter((s) => s.enabled).map((s) => s.key),
        );
        setTransferEnabled(enabled.has("transfer"));
        const collect = data.skills?.find((s) => s.key === "collect");
        setCollectEnabled(Boolean(collect?.enabled ?? enabled.has("collect")));
        if (enabled.has("welcome")) {
          const welcomeSkill = data.skills?.find((s) => s.key === "welcome");
          const content =
            (fa
              ? welcomeSkill?.config?.messageFa
              : welcomeSkill?.config?.messageEn) || fallbackWelcome;
          seed.push({
            id: "welcome",
            role: "assistant",
            content,
            createdAt: new Date().toISOString(),
          });
        }
      } catch {
        seed.push({
          id: "welcome",
          role: "assistant",
          content: fallbackWelcome,
          createdAt: new Date().toISOString(),
        });
      }
      if (!cancelled) setMessages(seed);
    })();
    return () => {
      cancelled = true;
    };
  }, [fa, fallbackWelcome]);

  useEffect(() => {
    void fetch("/api/routing", { cache: "no-store" })
      .then((r) => r.json())
      .then((data) => {
        setDepartments(data.departments ?? []);
        setTeams(data.teams ?? []);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!sessionId || !accessKey) return;
    if (status !== "waiting_agent" && status !== "with_agent") return;
    const timer = setInterval(async () => {
      const q = new URLSearchParams({ sessionId, accessKey });
      const res = await fetch(`/api/chat?${q}`);
      if (!res.ok) return;
      const data = await res.json();
      setMessages(data.messages);
      setStatus(data.status);
    }, 2500);
    return () => clearInterval(timer);
  }, [sessionId, accessKey, status]);

  async function send(text: string) {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setInput("");
    setError(null);
    const optimistic: ChatMessage = {
      id: `tmp-${Date.now()}`,
      role: "user",
      content: trimmed,
      createdAt: new Date().toISOString(),
    };
    setMessages((m) => [...m, optimistic]);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(accessKey ? { "X-Chat-Access-Key": accessKey } : {}),
        },
        body: JSON.stringify({
          message: trimmed,
          sessionId: sessionId ?? undefined,
          model: selectedModel,
          ...(visitor
            ? { visitor: { name: visitor.name, contact: visitor.contact } }
            : {}),
        }),
      });
      if (!res.ok) throw new Error("send failed");
      const session = await res.json();
      setSessionId(session.id);
      if (session.accessKey) setAccessKey(session.accessKey);
      setMessages(session.messages);
      setStatus(session.status);
      setHandoffSuggested(Boolean(session.handoffSuggested));
    } catch {
      setError(
        fa
          ? "ارسال پیام با خطا روبه‌رو شد. لطفاً دوباره تلاش کنید."
          : "Could not send the message. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function requestHandoff() {
    if (!sessionId || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/handoff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "request",
          sessionId,
          departmentId: departmentId || undefined,
          teamId: teamId || undefined,
        }),
      });
      const session = await res.json();
      setMessages(session.messages);
      setStatus(session.status);
      setHandoffSuggested(false);
    } catch {
      setError(fa ? "خطا در ارجاع" : "Handoff error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="chat-page-widget">
      <div className="status-bar">
        <span
          className={`badge ${
            status === "with_agent" ? "ok" : status === "waiting_agent" ? "warn" : ""
          }`}
        >
          {fa ? "وضعیت" : "Status"}: {statusLabel[status]}
        </span>
        {transferEnabled &&
          (handoffSuggested || status === "bot") &&
          status !== "with_agent" && (
          <div className="handoff-controls">
            <select
              value={departmentId}
              onChange={(e) => {
                setDepartmentId(e.target.value);
                setTeamId("");
              }}
              aria-label={fa ? "اداره" : "Department"}
            >
              <option value="">{fa ? "اداره (اختیاری)" : "Department (optional)"}</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            <select
              value={teamId}
              onChange={(e) => setTeamId(e.target.value)}
              aria-label={fa ? "تیم" : "Team"}
              disabled={!departmentId}
            >
              <option value="">{fa ? "تیم (اختیاری)" : "Team (optional)"}</option>
              {teamsForDept.map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name}
                </option>
              ))}
            </select>
            <button
              className="btn warn"
              type="button"
              disabled={busy || !sessionId}
              onClick={() => void requestHandoff()}
            >
              {fa ? "اتصال به کارشناس زنده" : "Connect to live agent"}
            </button>
          </div>
        )}
      </div>

      <div className="chat-page-widget__panel">
        <AgentChatPanel
          variant="panel"
          className="chat-page-agent"
          title={t.nav.aiAgent}
          subtitle={
            fa
              ? "دانش سازمانی · بخشنامه · قانون · FAQ"
              : "Org knowledge · circulars · law · FAQ"
          }
          messages={toPanelMessages(messages)}
          input={input}
          onInputChange={setInput}
          onSend={(text) => void send(text)}
          busy={busy}
          error={error}
          selectedModel={selectedModel}
          onModelChange={setSelectedModel}
          collectSkillEnabled={collectEnabled}
          onSkillToggle={(skill) => {
            if (skill.key === "collect") {
              setCollectEnabled(skill.enabled);
              if (!skill.enabled) setVisitor(null);
            }
          }}
          collectForm={{
            enabled: collectEnabled,
            completed: Boolean(visitor),
            visitor: visitor || undefined,
            onSubmit: (info) => setVisitor(info),
          }}
        />
      </div>
    </div>
  );
}
