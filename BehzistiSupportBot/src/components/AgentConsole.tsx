"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  ChatSession,
  Department,
  DistributionMode,
  LiveAgent,
  Team,
} from "@/lib/types";

type Tab = "queue" | "org" | "settings";

export function AgentConsole() {
  const [tab, setTab] = useState<Tab>("queue");
  const [queue, setQueue] = useState<ChatSession[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [agents, setAgents] = useState<LiveAgent[]>([]);
  const [mode, setMode] = useState<DistributionMode>("shared_queue");
  const [loadByAgent, setLoadByAgent] = useState<Record<string, number>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selected, setSelected] = useState<ChatSession | null>(null);
  const [meId, setMeId] = useState("");
  const [filterDept, setFilterDept] = useState("");
  const [filterTeam, setFilterTeam] = useState("");
  const [assignAgentId, setAssignAgentId] = useState("");
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [deptName, setDeptName] = useState("");
  const [teamName, setTeamName] = useState("");
  const [teamDeptId, setTeamDeptId] = useState("");
  const [agentName, setAgentName] = useState("");
  const [agentDeptId, setAgentDeptId] = useState("");
  const [agentTeamId, setAgentTeamId] = useState("");

  const me = useMemo(
    () => agents.find((a) => a.id === meId) || null,
    [agents, meId],
  );

  const teamsForFilter = useMemo(
    () =>
      filterDept ? teams.filter((t) => t.departmentId === filterDept) : teams,
    [teams, filterDept],
  );

  const teamsForNewAgent = useMemo(
    () =>
      agentDeptId ? teams.filter((t) => t.departmentId === agentDeptId) : [],
    [teams, agentDeptId],
  );

  const assignableAgents = useMemo(() => {
    let list = agents;
    if (selected?.departmentId) {
      list = list.filter((a) => a.departmentId === selected.departmentId);
    }
    if (selected?.teamId) {
      list = list.filter((a) => a.teamId === selected.teamId);
    }
    return list;
  }, [agents, selected]);

  const refreshRouting = useCallback(async () => {
    const res = await fetch("/api/routing", { cache: "no-store" });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "خطا در بارگذاری ساختار سازمانی");
    setDepartments(data.departments ?? []);
    setTeams(data.teams ?? []);
    setAgents(data.agents ?? []);
    const raw = data.settings?.distributionMode as string | undefined;
    setMode(
      raw === "least_loaded" || raw === "automatic"
        ? "least_loaded"
        : raw === "manual_only"
          ? "manual_only"
          : "shared_queue",
    );
    setLoadByAgent(data.loadByAgent ?? {});
    if (!meId && data.agents?.[0]?.id) {
      setMeId(data.agents[0].id);
    }
    if (!teamDeptId && data.departments?.[0]?.id) {
      setTeamDeptId(data.departments[0].id);
    }
    if (!agentDeptId && data.departments?.[0]?.id) {
      setAgentDeptId(data.departments[0].id);
    }
  }, [meId, teamDeptId, agentDeptId]);

  const refreshQueue = useCallback(async () => {
    const params = new URLSearchParams();
    if (meId) params.set("agentId", meId);
    if (filterDept) params.set("departmentId", filterDept);
    if (filterTeam) params.set("teamId", filterTeam);
    const res = await fetch(`/api/handoff?${params.toString()}`, { cache: "no-store" });
    const data = await res.json();
    setQueue(data.sessions ?? []);
    if (data.distributionMode) setMode(data.distributionMode);
    if (data.departments) setDepartments(data.departments);
    if (data.teams) setTeams(data.teams);
    if (data.agents) setAgents(data.agents);
  }, [meId, filterDept, filterTeam]);

  useEffect(() => {
    void refreshRouting().catch((e: unknown) =>
      setError(e instanceof Error ? e.message : "خطا"),
    );
  }, [refreshRouting]);

  useEffect(() => {
    void refreshQueue();
    const t = setInterval(() => void refreshQueue(), 2500);
    return () => clearInterval(t);
  }, [refreshQueue]);

  useEffect(() => {
    if (!selectedId) {
      setSelected(null);
      return;
    }
    const load = async () => {
      const res = await fetch(`/api/chat?sessionId=${selectedId}`);
      if (res.ok) setSelected(await res.json());
    };
    void load();
    const t = setInterval(() => void load(), 2000);
    return () => clearInterval(t);
  }, [selectedId]);

  async function claim() {
    if (!selectedId || !me) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/handoff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "claim",
          sessionId: selectedId,
          agentId: me.id,
          agentName: me.name,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "پذیرش ناموفق بود");
      setSelected(data);
      await refreshQueue();
      await refreshRouting();
    } catch (e) {
      setError(e instanceof Error ? e.message : "خطا");
    } finally {
      setBusy(false);
    }
  }

  async function assign() {
    if (!selectedId || !assignAgentId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/handoff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "assign",
          sessionId: selectedId,
          agentId: assignAgentId,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "ارجاع ناموفق بود");
      setSelected(data);
      await refreshQueue();
      await refreshRouting();
    } catch (e) {
      setError(e instanceof Error ? e.message : "خطا");
    } finally {
      setBusy(false);
    }
  }

  async function sendReply() {
    if (!selectedId || !reply.trim()) return;
    setBusy(true);
    try {
      const res = await fetch("/api/handoff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "reply",
          sessionId: selectedId,
          message: reply.trim(),
        }),
      });
      setSelected(await res.json());
      setReply("");
      await refreshQueue();
    } finally {
      setBusy(false);
    }
  }

  async function closeSession() {
    if (!selectedId) return;
    setBusy(true);
    try {
      const res = await fetch("/api/handoff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "close", sessionId: selectedId }),
      });
      setSelected(await res.json());
      await refreshQueue();
    } finally {
      setBusy(false);
    }
  }

  async function saveMode(next: DistributionMode) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/routing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "setMode", distributionMode: next }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "ذخیره حالت ناموفق بود");
      setMode(data.settings.distributionMode);
    } catch (e) {
      setError(e instanceof Error ? e.message : "خطا");
    } finally {
      setBusy(false);
    }
  }

  async function toggleOnline(agent: LiveAgent) {
    setBusy(true);
    try {
      const res = await fetch("/api/routing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "setAgentOnline",
          agentId: agent.id,
          online: !agent.online,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "به‌روزرسانی وضعیت ناموفق بود");
      setAgents(data.agents ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "خطا");
    } finally {
      setBusy(false);
    }
  }

  async function addDepartment() {
    if (!deptName.trim()) return;
    setBusy(true);
    try {
      const res = await fetch("/api/routing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "upsertDepartment",
          department: { name: deptName.trim() },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "افزودن اداره ناموفق بود");
      setDepartments(data.departments ?? []);
      setDeptName("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "خطا");
    } finally {
      setBusy(false);
    }
  }

  async function addTeam() {
    if (!teamName.trim() || !teamDeptId) return;
    setBusy(true);
    try {
      const res = await fetch("/api/routing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "upsertTeam",
          team: { name: teamName.trim(), departmentId: teamDeptId },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "افزودن تیم ناموفق بود");
      setTeams(data.teams ?? []);
      setTeamName("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "خطا");
    } finally {
      setBusy(false);
    }
  }

  async function addAgent() {
    if (!agentName.trim() || !agentDeptId || !agentTeamId) return;
    setBusy(true);
    try {
      const res = await fetch("/api/routing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "upsertAgent",
          agent: {
            name: agentName.trim(),
            departmentId: agentDeptId,
            teamId: agentTeamId,
            online: true,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "افزودن کارشناس ناموفق بود");
      setAgents(data.agents ?? []);
      setAgentName("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "خطا");
    } finally {
      setBusy(false);
    }
  }

  function deptNameOf(id?: string) {
    return departments.find((d) => d.id === id)?.name;
  }
  function teamNameOf(id?: string) {
    return teams.find((t) => t.id === id)?.name;
  }

  return (
    <div className="agent-console">
      <div className="agent-toolbar">
        <div className="agent-tabs" role="tablist">
          <button
            type="button"
            className={tab === "queue" ? "active" : ""}
            onClick={() => setTab("queue")}
          >
            صف گفتگو
          </button>
          <button
            type="button"
            className={tab === "org" ? "active" : ""}
            onClick={() => setTab("org")}
          >
            ادارات و تیم‌ها
          </button>
          <button
            type="button"
            className={tab === "settings" ? "active" : ""}
            onClick={() => setTab("settings")}
          >
            توزیع صف
          </button>
        </div>

        <label className="agent-me">
          من هستم:
          <select value={meId} onChange={(e) => setMeId(e.target.value)}>
            <option value="">— انتخاب کارشناس —</option>
            {agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({teamNameOf(a.teamId) || "بدون تیم"})
                {a.online ? "" : " · آفلاین"}
              </option>
            ))}
          </select>
        </label>

        <span className={`badge ${mode === "least_loaded" ? "ok" : "warn"}`}>
          توزیع:{" "}
          {mode === "least_loaded"
            ? "کمترین گفتگو"
            : mode === "manual_only"
              ? "فقط دستی"
              : "صف مشترک"}
        </span>
      </div>

      {error ? <p className="agent-error" role="alert">{error}</p> : null}

      {tab === "settings" ? (
        <section className="agent-panel">
          <h3>نحوه رسیدن گفتگو به اپراتور</h3>
          <p className="agent-help">
            مشخص کنید گفتگوی ارجاع‌شده چگونه به اپراتور داده شود.
          </p>
          <div className="mode-cards">
            <button
              type="button"
              className={`mode-card${mode === "shared_queue" ? " is-selected" : ""}`}
              disabled={busy}
              onClick={() => void saveMode("shared_queue")}
            >
              <strong>صف مشترک</strong>
              <span>همه اپراتورها گفتگوهای در انتظار را می‌بینند و یکی را برمی‌دارند.</span>
            </button>
            <button
              type="button"
              className={`mode-card${mode === "least_loaded" ? " is-selected" : ""}`}
              disabled={busy}
              onClick={() => void saveMode("least_loaded")}
            >
              <strong>اپراتور با کمترین گفتگو</strong>
              <span>
                هر گفتگو خودکار به اپراتور در دسترسی که کمترین گفتگوی باز را دارد داده می‌شود.
              </span>
            </button>
            <button
              type="button"
              className={`mode-card${mode === "manual_only" ? " is-selected" : ""}`}
              disabled={busy}
              onClick={() => void saveMode("manual_only")}
            >
              <strong>فقط تخصیص دستی</strong>
              <span>گفتگوها را خودتان به اپراتورها اختصاص می‌دهید.</span>
            </button>
          </div>
        </section>
      ) : null}

      {tab === "org" ? (
        <section className="agent-panel org-grid">
          <div>
            <h3>ادارات</h3>
            <ul className="org-list">
              {departments.map((d) => (
                <li key={d.id}>
                  <strong>{d.name}</strong>
                  {d.description ? <small>{d.description}</small> : null}
                </li>
              ))}
            </ul>
            <div className="org-form">
              <input
                value={deptName}
                onChange={(e) => setDeptName(e.target.value)}
                placeholder="نام اداره جدید"
              />
              <button className="btn" type="button" disabled={busy} onClick={() => void addDepartment()}>
                افزودن اداره
              </button>
            </div>
          </div>

          <div>
            <h3>تیم‌ها</h3>
            <ul className="org-list">
              {teams.map((t) => (
                <li key={t.id}>
                  <strong>{t.name}</strong>
                  <small>{deptNameOf(t.departmentId)}</small>
                </li>
              ))}
            </ul>
            <div className="org-form">
              <select value={teamDeptId} onChange={(e) => setTeamDeptId(e.target.value)}>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
              <input
                value={teamName}
                onChange={(e) => setTeamName(e.target.value)}
                placeholder="نام تیم جدید"
              />
              <button className="btn" type="button" disabled={busy} onClick={() => void addTeam()}>
                افزودن تیم
              </button>
            </div>
          </div>

          <div>
            <h3>کارشناسان</h3>
            <ul className="org-list">
              {agents.map((a) => (
                <li key={a.id}>
                  <div className="org-agent-row">
                    <div>
                      <strong>
                        {a.name} {a.online ? "🟢" : "⚪"}
                      </strong>
                      <small>
                        {deptNameOf(a.departmentId)} / {teamNameOf(a.teamId)} · بار:{" "}
                        {loadByAgent[a.id] || 0}
                      </small>
                    </div>
                    <button
                      className="btn secondary"
                      type="button"
                      disabled={busy}
                      onClick={() => void toggleOnline(a)}
                    >
                      {a.online ? "آفلاین کن" : "آنلاین کن"}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
            <div className="org-form">
              <select
                value={agentDeptId}
                onChange={(e) => {
                  setAgentDeptId(e.target.value);
                  setAgentTeamId("");
                }}
              >
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
              <select value={agentTeamId} onChange={(e) => setAgentTeamId(e.target.value)}>
                <option value="">— تیم —</option>
                {teamsForNewAgent.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
              <input
                value={agentName}
                onChange={(e) => setAgentName(e.target.value)}
                placeholder="نام کارشناس"
              />
              <button className="btn" type="button" disabled={busy} onClick={() => void addAgent()}>
                افزودن کارشناس
              </button>
            </div>
          </div>
        </section>
      ) : null}

      {tab === "queue" ? (
        <div className="agent-layout">
          <aside className="queue">
            <h3>صف ارجاع زنده ({queue.length})</h3>
            <div className="queue-filters">
              <select
                value={filterDept}
                onChange={(e) => {
                  setFilterDept(e.target.value);
                  setFilterTeam("");
                }}
              >
                <option value="">همه ادارات</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
              <select value={filterTeam} onChange={(e) => setFilterTeam(e.target.value)}>
                <option value="">همه تیم‌ها</option>
                {teamsForFilter.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            <ul className="queue-list">
              {queue.length === 0 && (
                <li style={{ padding: "0.85rem", color: "var(--muted)" }}>
                  فعلاً موردی در صف نیست.
                </li>
              )}
              {queue.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    className={selectedId === s.id ? "active" : ""}
                    onClick={() => setSelectedId(s.id)}
                  >
                    {s.userLabel || "کاربر"}
                    <small>
                      {s.status === "waiting_agent" ? "در انتظار" : "در حال گفتگو"}
                      {s.departmentName ? ` · ${s.departmentName}` : ""}
                      {s.teamName ? ` / ${s.teamName}` : ""}
                      {s.agentName ? ` · ${s.agentName}` : ""}
                      {s.assignedBy ? ` · ${s.assignedBy === "automatic" ? "خودکار" : s.assignedBy === "manual" ? "ارجاع دستی" : "پذیرش"}` : ""}
                      {" · "}
                      {new Date(s.updatedAt).toLocaleTimeString("fa-IR")}
                    </small>
                  </button>
                </li>
              ))}
            </ul>
          </aside>

          <section className="agent-chat">
            <div
              className="head"
              style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}
            >
              <strong style={{ flex: 1 }}>گفتگوی انتخاب‌شده</strong>
              <button
                className="btn secondary"
                type="button"
                disabled={!selectedId || busy || !me}
                onClick={() => void claim()}
              >
                پذیرش توسط من
              </button>
              <button
                className="btn warn"
                type="button"
                disabled={!selectedId || busy}
                onClick={() => void closeSession()}
              >
                بستن
              </button>
            </div>

            {selected && selected.status === "waiting_agent" ? (
              <div className="assign-bar">
                <select
                  value={assignAgentId}
                  onChange={(e) => setAssignAgentId(e.target.value)}
                >
                  <option value="">— ارجاع دستی به کارشناس —</option>
                  {assignableAgents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                      {a.online ? "" : " (آفلاین)"} · بار {loadByAgent[a.id] || 0}
                    </option>
                  ))}
                </select>
                <button
                  className="btn"
                  type="button"
                  disabled={busy || !assignAgentId}
                  onClick={() => void assign()}
                >
                  ارجاع دستی
                </button>
              </div>
            ) : null}

            {!selected ? (
              <div style={{ padding: "1.25rem", color: "var(--muted)" }}>
                یک گفتگو از صف انتخاب کنید.
              </div>
            ) : (
              <>
                <div className="session-meta">
                  {[
                    selected.departmentName,
                    selected.teamName,
                    selected.agentName,
                    selected.assignedBy === "automatic"
                      ? "تخصیص خودکار"
                      : selected.assignedBy === "manual"
                        ? "ارجاع دستی"
                        : selected.assignedBy === "claim"
                          ? "پذیرش کارشناس"
                          : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
                <div className="messages" style={{ minHeight: 320 }}>
                  {selected.messages.map((m) => (
                    <div key={m.id} className={`bubble ${m.role}`}>
                      {m.content}
                    </div>
                  ))}
                </div>
                <div className="composer">
                  <textarea
                    value={reply}
                    onChange={(e) => setReply(e.target.value)}
                    placeholder="پاسخ کارشناس…"
                    rows={2}
                    disabled={selected.status !== "with_agent"}
                  />
                  <button
                    className="btn"
                    type="button"
                    disabled={busy || selected.status !== "with_agent" || !reply.trim()}
                    onClick={() => void sendReply()}
                  >
                    ارسال
                  </button>
                </div>
              </>
            )}
          </section>
        </div>
      ) : null}
    </div>
  );
}
