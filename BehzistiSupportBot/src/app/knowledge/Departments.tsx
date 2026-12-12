"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useLocale } from "@/lib/i18n/locale";
import {
  ACCESS_PERMISSIONS,
  AGENT_ROLES,
  accessForRole,
  ACCESS_LABELS_EN,
  ACCESS_LABELS_FA,
  ROLE_LABELS_EN,
  ROLE_LABELS_FA,
} from "@/lib/roles";
import type {
  AgentRole,
  BusinessHours,
  Department,
  DepartmentOrgNode,
  DistributionMode,
  LiveAgent,
  MemberAccess,
  Team,
} from "@/lib/types";
import { departmentsTabAllowed } from "@/lib/nav-access";
import { OrgTreeEditor } from "./OrgTreeEditor";
import { TaxonomyQueue } from "./TaxonomyQueue";
import "./departments.css";
import "./org-tree.css";

type DepartmentsProps = {
  access?: MemberAccess | null;
  bypassed?: boolean;
  role?: string | null;
};

type TabId = "members" | "departments" | "distribution" | "hours" | "taxonomy";

type RoutingPayload = {
  settings?: {
    distributionMode?: DistributionMode;
    maxOpenChatsPerAgent?: number;
    businessHours?: BusinessHours;
  };
  departments: Department[];
  teams: Team[];
  agents: LiveAgent[];
  loadByAgent?: Record<string, number>;
};

const DISTRIBUTION_OPTIONS: DistributionMode[] = [
  "shared_queue",
  "least_loaded",
  "manual_only",
];

function normalizeMode(mode?: string): DistributionMode {
  if (mode === "least_loaded" || mode === "automatic") return "least_loaded";
  if (mode === "manual_only") return "manual_only";
  return "shared_queue";
}

const DAY_KEYS = ["sat", "sun", "mon", "tue", "wed", "thu", "fri"] as const;

export function Departments({
  access = null,
  bypassed = false,
  role = null,
}: DepartmentsProps = {}) {
  const { locale, dir, t } = useLocale();
  const labels = t.departmentsPage;
  const roleLabels = locale === "fa" ? ROLE_LABELS_FA : ROLE_LABELS_EN;
  const accessLabels = locale === "fa" ? ACCESS_LABELS_FA : ACCESS_LABELS_EN;
  const tabOpts = { bypassed, role };
  const searchParams = useSearchParams();
  const tabFromUrl = searchParams.get("tab") as TabId | null;

  const [tab, setTab] = useState<TabId>(
    tabFromUrl &&
      ["members", "departments", "distribution", "hours", "taxonomy"].includes(
        tabFromUrl,
      )
      ? tabFromUrl
      : "members",
  );

  useEffect(() => {
    if (
      tabFromUrl &&
      ["members", "departments", "distribution", "hours", "taxonomy"].includes(
        tabFromUrl,
      )
    ) {
      setTab(tabFromUrl);
    }
  }, [tabFromUrl]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [agents, setAgents] = useState<LiveAgent[]>([]);
  const [loadByAgent, setLoadByAgent] = useState<Record<string, number>>({});
  const [mode, setMode] = useState<DistributionMode>("shared_queue");
  const [maxOpenChats, setMaxOpenChats] = useState(5);
  const [hours, setHours] = useState<BusinessHours | null>(null);
  const [showDeleted, setShowDeleted] = useState(false);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const [editing, setEditing] = useState<LiveAgent | null>(null);
  const [draftName, setDraftName] = useState("");
  const [draftEmail, setDraftEmail] = useState("");
  const [draftDept, setDraftDept] = useState("");
  const [draftTeam, setDraftTeam] = useState("");
  const [draftRole, setDraftRole] = useState<AgentRole>("agent");
  const [draftAccess, setDraftAccess] = useState<MemberAccess>(accessForRole("agent"));
  const [isCreating, setIsCreating] = useState(false);

  const [deptName, setDeptName] = useState("");
  const [teamName, setTeamName] = useState("");
  const [teamDeptId, setTeamDeptId] = useState("");
  const [teamLinkedDepts, setTeamLinkedDepts] = useState<string[]>([]);
  const [teamMemberIds, setTeamMemberIds] = useState<string[]>([]);
  const [teamAdminIds, setTeamAdminIds] = useState<string[]>([]);
  const [orgTreeDeptId, setOrgTreeDeptId] = useState<string>("");
  const [deptModalOpen, setDeptModalOpen] = useState(false);
  const [editingDeptId, setEditingDeptId] = useState<string | null>(null);
  const [deptAiEnabled, setDeptAiEnabled] = useState(true);
  const [deptMemberIds, setDeptMemberIds] = useState<string[]>([]);
  const [deptMemberSearch, setDeptMemberSearch] = useState("");
  const [deptHelpOpen, setDeptHelpOpen] = useState(false);

  function formatLabel(template: string, values: Record<string, string | number>) {
    return template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ""));
  }

  const eligibleMembers = useMemo(
    () =>
      agents.filter(
        (a) => !a.deleted && (a.role === "admin" || a.role === "supervisor" || a.role === "agent"),
      ),
    [agents],
  );

  const filteredEligibleMembers = useMemo(() => {
    const q = deptMemberSearch.trim().toLowerCase();
    if (!q) return eligibleMembers;
    return eligibleMembers.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        (a.email || "").toLowerCase().includes(q) ||
        roleLabels[a.role].toLowerCase().includes(q),
    );
  }, [eligibleMembers, deptMemberSearch, roleLabels]);

  function openDeptModal(dept?: Department) {
    if (dept) {
      setEditingDeptId(dept.id);
      setDeptName(dept.name);
      setDeptAiEnabled(dept.aiEnabled !== false);
      setDeptMemberIds([...(dept.memberIds || [])]);
    } else {
      setEditingDeptId(null);
      setDeptName("");
      setDeptAiEnabled(true);
      setDeptMemberIds([]);
    }
    setDeptMemberSearch("");
    setDeptModalOpen(true);
  }

  function closeDeptModal() {
    setDeptModalOpen(false);
    setEditingDeptId(null);
    setDeptName("");
    setDeptMemberSearch("");
    setDeptMemberIds([]);
  }

  function toggleDeptMember(id: string) {
    setDeptMemberIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  async function saveDepartment() {
    if (!deptName.trim()) return;
    const data = await postRouting({
      action: "upsertDepartment",
      department: {
        id: editingDeptId || undefined,
        name: deptName.trim(),
        aiEnabled: deptAiEnabled,
        memberIds: deptMemberIds,
      },
    });
    if (data) closeDeptModal();
  }

  const applyPayload = useCallback((data: RoutingPayload) => {
    setDepartments(data.departments ?? []);
    setTeams(data.teams ?? []);
    setAgents(data.agents ?? []);
    setLoadByAgent(data.loadByAgent ?? {});
    setMode(normalizeMode(data.settings?.distributionMode));
    if (typeof data.settings?.maxOpenChatsPerAgent === "number") {
      setMaxOpenChats(Math.min(50, Math.max(1, data.settings.maxOpenChatsPerAgent)));
    }
    if (data.settings?.businessHours) setHours(data.settings.businessHours);
    if (!teamDeptId && data.departments?.[0]?.id) setTeamDeptId(data.departments[0].id);
  }, [teamDeptId]);

  const refresh = useCallback(async () => {
    const res = await fetch("/api/routing", { cache: "no-store" });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || labels.loadError);
    applyPayload(data);
  }, [applyPayload, labels.loadError]);

  async function postRouting(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const res = await fetch("/api/routing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || labels.saveError);
      applyPayload(data);
      setOk(labels.saved);
      return data as RoutingPayload;
    } catch (e) {
      setError(e instanceof Error ? e.message : labels.saveError);
      return null;
    } finally {
      setBusy(false);
    }
  }

  const visibleAgents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return agents
      .filter((a) => (showDeleted ? a.deleted : !a.deleted))
      .filter((a) => {
        if (!q) return true;
        return (
          a.name.toLowerCase().includes(q) ||
          (a.email || "").toLowerCase().includes(q) ||
          roleLabels[a.role].toLowerCase().includes(q)
        );
      });
  }, [agents, search, showDeleted, roleLabels]);

  const totalPages = Math.max(1, Math.ceil(visibleAgents.length / pageSize));
  const pageSafe = Math.min(page, totalPages);
  const pageRows = visibleAgents.slice((pageSafe - 1) * pageSize, pageSafe * pageSize);

  const draftTeams = useMemo(
    () => teams.filter((t) => t.departmentId === draftDept),
    [teams, draftDept],
  );

  function openCreate() {
    const firstDept = departments[0]?.id || "";
    const firstTeam = teams.find((t) => t.departmentId === firstDept)?.id || "";
    setIsCreating(true);
    setEditing(null);
    setDraftName("");
    setDraftEmail("");
    setDraftDept(firstDept);
    setDraftTeam(firstTeam);
    setDraftRole("agent");
    setDraftAccess(accessForRole("agent"));
  }

  function openEdit(agent: LiveAgent) {
    setIsCreating(false);
    setEditing(agent);
    setDraftName(agent.name);
    setDraftEmail(agent.email || "");
    setDraftDept(agent.departmentId);
    setDraftTeam(agent.teamId);
    setDraftRole(agent.role);
    setDraftAccess({ ...agent.access });
  }

  function closeEditor() {
    setEditing(null);
    setIsCreating(false);
  }

  async function saveMember() {
    if (!draftName.trim() || !draftDept || !draftTeam) return;
    const data = await postRouting({
      action: "upsertAgent",
      agent: {
        id: editing?.id,
        name: draftName.trim(),
        email: draftEmail.trim(),
        departmentId: draftDept,
        teamId: draftTeam,
        role: draftRole,
        access: draftAccess,
        online: editing?.online ?? true,
        deleted: editing?.deleted ?? false,
      },
    });
    if (data) closeEditor();
  }

  async function softDelete(agent: LiveAgent) {
    await postRouting({
      action: "setAgentDeleted",
      agentId: agent.id,
      deleted: true,
    });
  }

  async function restore(agent: LiveAgent) {
    await postRouting({
      action: "setAgentDeleted",
      agentId: agent.id,
      deleted: false,
    });
  }

  function roleBadgeClass(role: AgentRole) {
    if (role === "admin") return "tm-badge tm-badge--primary";
    if (role === "supervisor") return "tm-badge tm-badge--warn";
    if (role === "viewer") return "tm-badge tm-badge--muted";
    return "tm-badge tm-badge--secondary";
  }

  const tabs = useMemo(
    () =>
      (
        [
          { id: "members" as const, label: labels.tabMembers },
          { id: "departments" as const, label: labels.tabDepartments },
          {
            id: "taxonomy" as const,
            label: locale === "fa" ? "طبقه‌بندی" : "Taxonomy",
          },
          { id: "distribution" as const, label: labels.tabDistribution },
          { id: "hours" as const, label: labels.tabHours },
        ] as Array<{ id: TabId; label: string }>
      ).filter((item) => departmentsTabAllowed(item.id, access, tabOpts)),
    [labels, locale, access, bypassed, role],
  );

  useEffect(() => {
    if (!tabs.length) return;
    if (!tabs.some((item) => item.id === tab)) {
      setTab(tabs[0].id);
    }
  }, [tabs, tab]);

  return (
    <div className="tm-page" dir={dir}>
      <nav className="tm-breadcrumb" aria-label="breadcrumb">
        <ol>
          <li>
            <a href="/overview">{labels.crumbBots}</a>
          </li>
          <li aria-hidden="true">•</li>
          <li>
            <a href="/profile">{labels.crumbBot}</a>
          </li>
          <li aria-hidden="true">•</li>
          <li aria-current="page">{labels.crumbTeam}</li>
        </ol>
      </nav>

      <div className="tm-shell">
        <header className="tm-header">
          <div>
            <h1 className="tm-title">{labels.title}</h1>
            <p className="tm-desc">{labels.description}</p>
          </div>
          <div className="tm-tabs" role="tablist" aria-label={labels.title}>
            {tabs.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                data-state={tab === item.id ? "active" : "inactive"}
                className={`tm-tab${tab === item.id ? " is-active" : ""}`}
                onClick={() => setTab(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </header>

        {error ? <p className="tm-alert tm-alert--error">{error}</p> : null}
        {ok ? <p className="tm-alert tm-alert--ok">{ok}</p> : null}

        {tab === "members" ? (
          <section className="tm-panel">
            <div className="tm-toolbar">
              <label className="tm-search">
                <span className="tm-search__icon" aria-hidden>
                  ⌕
                </span>
                <input
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder={labels.searchPlaceholder}
                  aria-label={labels.searchPlaceholder}
                />
              </label>
              <div className="tm-toolbar__actions">
                <button
                  type="button"
                  className={`tm-btn tm-btn--ghost${showDeleted ? " is-on" : ""}`}
                  onClick={() => {
                    setShowDeleted((v) => !v);
                    setPage(1);
                  }}
                >
                  {labels.deletedOperators}
                </button>
                <button
                  type="button"
                  className="tm-btn tm-btn--primary"
                  disabled={busy || departments.length === 0 || teams.length === 0}
                  onClick={openCreate}
                >
                  {labels.addOperator}
                </button>
              </div>
            </div>

            <div className="tm-table-wrap">
              <table className="tm-table">
                <thead>
                  <tr>
                    <th>{labels.colName}</th>
                    <th>{labels.colRole}</th>
                    <th>{labels.colEmail}</th>
                    <th>{labels.colPerformance}</th>
                    <th>
                      <span className="tm-sr-only">{labels.colActions}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {pageRows.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="tm-empty-cell">
                        {showDeleted ? labels.emptyDeleted : labels.emptyMembers}
                      </td>
                    </tr>
                  ) : (
                    pageRows.map((agent) => (
                      <tr key={agent.id}>
                        <td>
                          <div className="tm-person">
                            <span
                              className={`tm-avatar${agent.online && !agent.deleted ? " is-online" : ""}`}
                              aria-hidden
                            >
                              {agent.name.slice(0, 1)}
                            </span>
                            <span className="tm-person__meta">
                              <span className="tm-person__name">{agent.name}</span>
                              <span className="tm-person__sub">
                                {departments.find((d) => d.id === agent.departmentId)?.name}
                                {" / "}
                                {teams.find((t) => t.id === agent.teamId)?.name}
                              </span>
                            </span>
                          </div>
                        </td>
                        <td>
                          <span className={roleBadgeClass(agent.role)}>
                            {roleLabels[agent.role]}
                          </span>
                        </td>
                        <td>
                          {agent.email ? (
                            <span>{agent.email}</span>
                          ) : (
                            <>
                              <span aria-hidden>—</span>
                              <span className="tm-sr-only">{labels.noEmail}</span>
                            </>
                          )}
                        </td>
                        <td>
                          <span className="tm-perf">
                            {labels.load}: {loadByAgent[agent.id] || 0}
                          </span>
                        </td>
                        <td>
                          <div className="tm-row-actions">
                            <button
                              type="button"
                              className="tm-icon-btn"
                              aria-label={`${labels.edit} ${agent.name}`}
                              onClick={() => openEdit(agent)}
                            >
                              ✎
                            </button>
                            {agent.deleted ? (
                              <button
                                type="button"
                                className="tm-icon-btn"
                                aria-label={`${labels.restore} ${agent.name}`}
                                disabled={busy}
                                onClick={() => void restore(agent)}
                              >
                                ↺
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="tm-icon-btn tm-icon-btn--danger"
                                aria-label={`${labels.remove} ${agent.name}`}
                                disabled={busy || agent.role === "admin"}
                                onClick={() => void softDelete(agent)}
                              >
                                ⌫
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="tm-pagination">
              <label>
                {labels.rowsPerPage}
                <select
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setPage(1);
                  }}
                >
                  {[5, 10, 20, 30].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
              <div className="tm-pagination__nav">
                <p>
                  {pageSafe} {labels.pageOf} {totalPages}
                </p>
                <button
                  type="button"
                  disabled={pageSafe <= 1}
                  aria-label={labels.pagePrev}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  ‹
                </button>
                <button
                  type="button"
                  disabled={pageSafe >= totalPages}
                  aria-label={labels.pageNext}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  ›
                </button>
              </div>
            </div>
          </section>
        ) : null}

{tab === "departments" ? (
          <section className="tm-panel tm-dept-panel">
            <header className="tm-dept-header">
              <p className="tm-dept-intro">{labels.deptTabIntro}</p>
              <button
                type="button"
                className="tm-btn tm-btn--brand"
                disabled={busy}
                onClick={() => openDeptModal()}
              >
                <span aria-hidden>+</span>
                {labels.newDepartment}
              </button>
            </header>

            {departments.length === 0 ? (
              <div className="tm-dept-empty">
                <span className="tm-dept-empty__icon" aria-hidden>
                  ⌂
                </span>
                <p className="tm-dept-empty__title">{labels.emptyDeptTitle}</p>
                <p className="tm-dept-empty__desc">{labels.emptyDeptDesc}</p>
                <button
                  type="button"
                  className="tm-btn tm-btn--brand"
                  disabled={busy}
                  onClick={() => openDeptModal()}
                >
                  <span aria-hidden>+</span>
                  {labels.firstDepartment}
                </button>
              </div>
            ) : (
              <ul className="tm-dept-list">
                {departments.map((d) => {
                  const count = (d.memberIds || []).length;
                  const treeCount = (d.orgTree || []).length;
                  return (
                    <li key={d.id} className="tm-dept-card">
                      <div>
                        <strong>{d.name}</strong>
                        <p>
                          {formatLabel(labels.memberCount, { n: count })}
                          {" · "}
                          {d.aiEnabled === false ? labels.aiOff : labels.aiOn}
                          {" · "}
                          {locale === "fa"
                            ? `${treeCount} سطح سلسله‌مراتبی`
                            : `${treeCount} hierarchy levels`}
                        </p>
                      </div>
                      <div className="tm-inline-actions">
                        <button
                          type="button"
                          className="tm-btn tm-btn--ghost tm-btn--sm"
                          onClick={() => setOrgTreeDeptId(d.id)}
                        >
                          {locale === "fa" ? "ساختار درختی" : "Org tree"}
                        </button>
                        <button
                          type="button"
                          className="tm-btn tm-btn--ghost"
                          onClick={() => openDeptModal(d)}
                        >
                          {labels.edit}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {departments.length > 0 ? (
              <div className="tm-org-tree-wrap">
                <label className="tm-field">
                  <span className="tm-field__label">
                    {locale === "fa"
                      ? "انتخاب حوزه برای ویرایش ساختار سلسله‌مراتبی"
                      : "Select domain to edit hierarchy"}
                  </span>
                  <select
                    value={orgTreeDeptId || departments[0]?.id || ""}
                    onChange={(e) => setOrgTreeDeptId(e.target.value)}
                  >
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </label>
                {(() => {
                  const deptId = orgTreeDeptId || departments[0]?.id || "";
                  const dept = departments.find((d) => d.id === deptId);
                  if (!dept) return null;
                  return (
                    <OrgTreeEditor
                      key={dept.id}
                      departmentId={dept.id}
                      departmentName={dept.name}
                      nodes={dept.orgTree || []}
                      agents={agents}
                      busy={busy}
                      rtl={locale === "fa"}
                      onSave={async (nodes: DepartmentOrgNode[]) => {
                        const data = await postRouting({
                          action: "setDepartmentOrgTree",
                          departmentId: dept.id,
                          orgTree: nodes,
                        });
                        if (!data) {
                          throw new Error(
                            locale === "fa"
                              ? "ذخیره ساختار ناموفق بود"
                              : "Failed to save hierarchy",
                          );
                        }
                      }}
                    />
                  );
                })()}
              </div>
            ) : null}

            <details
              className="tm-dept-help"
              open={deptHelpOpen}
              onToggle={(e) => setDeptHelpOpen((e.target as HTMLDetailsElement).open)}
            >
              <summary>
                <span aria-hidden>?</span>
                {labels.howDeptWork}
              </summary>
              <dl>
                <div>
                  <dt>{labels.howDeptRoutingQ}</dt>
                  <dd>{labels.howDeptRoutingA}</dd>
                </div>
                <div>
                  <dt>{labels.howDeptVisibilityQ}</dt>
                  <dd>{labels.howDeptVisibilityA}</dd>
                </div>
                <div>
                  <dt>{labels.howDeptAiQ}</dt>
                  <dd>{labels.howDeptAiA}</dd>
                </div>
                <div>
                  <dt>{labels.howDeptNoneQ}</dt>
                  <dd>{labels.howDeptNoneA}</dd>
                </div>
              </dl>
            </details>

            {departments.length > 0 ? (
              <div className="tm-dept-teams">
                <h2 className="tm-section-title">{labels.teams}</h2>
                <p className="tm-toolbar__hint">
                  {locale === "fa"
                    ? "تیم می‌تواند داخل یک اداره یا بین چند اداره باشد. مدیران تیم فایل‌های بارگذاری‌شده را با اعضا، نقش یا اداره به اشتراک می‌گذارند."
                    : "Teams can be within one department or across departments. Team admins share uploaded files by member, role, or department."}
                </p>
                <ul className="tm-list">
                  {teams.map((team) => (
                    <li key={team.id}>
                      <strong>{team.name}</strong>
                      <span>
                        {departments.find((d) => d.id === team.departmentId)?.name || "—"}
                        {(team.linkedDepartmentIds || []).length
                          ? ` +${(team.linkedDepartmentIds || []).length}`
                          : ""}
                      </span>
                    </li>
                  ))}
                </ul>
                <div className="tm-team-form">
                  <div className="tm-inline-form">
                    <select
                      value={teamDeptId}
                      onChange={(e) => setTeamDeptId(e.target.value)}
                    >
                      {departments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                    <input
                      value={teamName}
                      onChange={(e) => setTeamName(e.target.value)}
                      placeholder={labels.newTeamPlaceholder}
                    />
                  </div>
                  <label className="tm-field">
                    <span className="tm-field__label">
                      {locale === "fa"
                        ? "ادارات مرتبط (بین‌اداره‌ای، اختیاری)"
                        : "Linked departments (cross-dept, optional)"}
                    </span>
                    <select
                      multiple
                      value={teamLinkedDepts}
                      onChange={(e) =>
                        setTeamLinkedDepts(
                          Array.from(e.target.selectedOptions).map((o) => o.value),
                        )
                      }
                      size={Math.min(4, departments.length)}
                    >
                      {departments
                        .filter((d) => d.id !== teamDeptId)
                        .map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label className="tm-field">
                    <span className="tm-field__label">
                      {locale === "fa" ? "اعضا" : "Members"}
                    </span>
                    <select
                      multiple
                      value={teamMemberIds}
                      onChange={(e) =>
                        setTeamMemberIds(
                          Array.from(e.target.selectedOptions).map((o) => o.value),
                        )
                      }
                      size={Math.min(5, Math.max(3, agents.filter((a) => !a.deleted).length))}
                    >
                      {agents
                        .filter((a) => !a.deleted)
                        .map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name} ({roleLabels[a.role]})
                          </option>
                        ))}
                    </select>
                  </label>
                  <label className="tm-field">
                    <span className="tm-field__label">
                      {locale === "fa" ? "مدیران تیم" : "Team admins"}
                    </span>
                    <select
                      multiple
                      value={teamAdminIds}
                      onChange={(e) =>
                        setTeamAdminIds(
                          Array.from(e.target.selectedOptions).map((o) => o.value),
                        )
                      }
                      size={Math.min(4, Math.max(2, teamMemberIds.length || 2))}
                    >
                      {(teamMemberIds.length
                        ? agents.filter((a) => teamMemberIds.includes(a.id))
                        : agents.filter((a) => !a.deleted)
                      ).map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    className="tm-btn tm-btn--primary"
                    disabled={busy || !teamDeptId || !teamName.trim()}
                    onClick={() =>
                      void postRouting({
                        action: "upsertTeam",
                        team: {
                          name: teamName.trim(),
                          departmentId: teamDeptId,
                          linkedDepartmentIds: teamLinkedDepts,
                          memberIds: teamMemberIds,
                          adminIds: teamAdminIds.length
                            ? teamAdminIds
                            : teamMemberIds.slice(0, 1),
                        },
                      }).then((data) => {
                        if (data) {
                          setTeamName("");
                          setTeamLinkedDepts([]);
                          setTeamMemberIds([]);
                          setTeamAdminIds([]);
                        }
                      })
                    }
                  >
                    {labels.addTeam}
                  </button>
                </div>
              </div>
            ) : null}
          </section>
        ) : null}

        {deptModalOpen ? (
          <div
            className="tm-modal-backdrop"
            role="presentation"
            onClick={(e) => {
              if (e.target === e.currentTarget) closeDeptModal();
            }}
          >
            <div
              className="tm-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="dept-modal-title"
              tabIndex={-1}
            >
              <div className="tm-modal__header">
                <button
                  type="button"
                  className="tm-modal__close"
                  aria-label={labels.closeModal}
                  onClick={closeDeptModal}
                >
                  ×
                </button>
                <h2 id="dept-modal-title" className="tm-modal__title">
                  {editingDeptId ? labels.edit : labels.modalTitle}
                </h2>
              </div>
              <form
                className="tm-modal__body"
                onSubmit={(e) => {
                  e.preventDefault();
                  void saveDepartment();
                }}
              >
                <label className="tm-field">
                  <span className="tm-field__label">{labels.deptNameLabel}</span>
                  <input
                    id="departmentTitle"
                    name="departmentTitle"
                    maxLength={100}
                    dir="auto"
                    value={deptName}
                    onChange={(e) => setDeptName(e.target.value)}
                    autoFocus
                    required
                  />
                </label>

                <div className="tm-ai-toggle">
                  <button
                    type="button"
                    className={`tm-switch${deptAiEnabled ? " is-on" : ""}`}
                    role="switch"
                    aria-checked={deptAiEnabled}
                    aria-label={labels.aiReplyTitle}
                    onClick={() => setDeptAiEnabled((v) => !v)}
                  >
                    <span className="tm-switch__knob" />
                  </button>
                  <div>
                    <strong>{labels.aiReplyTitle}</strong>
                    <p>{labels.aiReplyDesc}</p>
                  </div>
                </div>

                <fieldset className="tm-members-field">
                  <legend>
                    <span>{labels.deptMembers}</span>
                    <span>
                      {formatLabel(labels.selectedCount, { n: deptMemberIds.length })}
                    </span>
                  </legend>
                  {deptMemberIds.length === 0 ? (
                    <p className="tm-members-field__hint">{labels.noMemberSelected}</p>
                  ) : null}
                  <label className="tm-field">
                    <span className="tm-field__label">{labels.searchColleague}</span>
                    <input
                      id="departmentMemberSearch"
                      name="departmentMemberSearch"
                      dir="auto"
                      autoComplete="off"
                      value={deptMemberSearch}
                      onChange={(e) => setDeptMemberSearch(e.target.value)}
                      role="combobox"
                      aria-expanded="true"
                      aria-controls="departmentMemberResults"
                    />
                    <span className="tm-field__caption">{labels.searchColleagueHint}</span>
                  </label>
                  <div id="departmentMemberResults" className="tm-member-results">
                    {eligibleMembers.length === 0 ? (
                      <p className="tm-member-results__empty">{labels.noOperatorsYet}</p>
                    ) : filteredEligibleMembers.length === 0 ? (
                      <p className="tm-member-results__empty">{labels.noMemberSelected}</p>
                    ) : (
                      <ul>
                        {filteredEligibleMembers.map((m) => {
                          const selected = deptMemberIds.includes(m.id);
                          const order = selected ? deptMemberIds.indexOf(m.id) + 1 : null;
                          return (
                            <li key={m.id}>
                              <button
                                type="button"
                                className={`tm-member-option${selected ? " is-selected" : ""}`}
                                onClick={() => toggleDeptMember(m.id)}
                              >
                                <span className="tm-avatar" aria-hidden>
                                  {m.name.slice(0, 1)}
                                </span>
                                <span className="tm-member-option__meta">
                                  <strong>{m.name}</strong>
                                  <small>
                                    {roleLabels[m.role]}
                                    {m.email ? ` · ${m.email}` : ""}
                                  </small>
                                </span>
                                {order != null ? (
                                  <span className="tm-member-option__order">{order}</span>
                                ) : (
                                  <span className="tm-member-option__add">+</span>
                                )}
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                  <p className="tm-members-field__footnote">{labels.membersFootnote}</p>
                </fieldset>

                <div className="tm-modal__actions">
                  <button
                    type="submit"
                    className="tm-btn tm-btn--brand"
                    disabled={busy || !deptName.trim()}
                  >
                    {labels.save}
                  </button>
                  <button
                    type="button"
                    className="tm-btn tm-btn--ghost"
                    onClick={closeDeptModal}
                  >
                    {labels.cancel}
                  </button>
                </div>
              </form>
            </div>
          </div>
        ) : null}

        {tab === "distribution" ? (
          <div className="tm-dist">
            <section className="tm-dist-card">
              <fieldset className="tm-dist-fieldset">
                <legend className="tm-dist-legend">
                  <h2 className="tm-dist-title">{labels.distributionTitle}</h2>
                  <p className="tm-dist-hint">{labels.distributionHint}</p>
                </legend>
                {DISTRIBUTION_OPTIONS.map((option) => {
                  const selected = mode === option;
                  const title =
                    option === "shared_queue"
                      ? labels.modeSharedQueue
                      : option === "least_loaded"
                        ? labels.modeLeastLoaded
                        : labels.modeManualOnly;
                  const desc =
                    option === "shared_queue"
                      ? labels.modeSharedQueueDesc
                      : option === "least_loaded"
                        ? labels.modeLeastLoadedDesc
                        : labels.modeManualOnlyDesc;
                  const radioId = `radio-distributionMode-${option}`;
                  return (
                    <label
                      key={option}
                      className={`tm-dist-option${selected ? " is-selected" : ""}`}
                    >
                      <div className="tm-dist-radio-row">
                        <input
                          id={radioId}
                          type="radio"
                          className="tm-sr-only"
                          name="distributionMode"
                          value={option}
                          checked={selected}
                          disabled={busy}
                          onChange={() =>
                            void postRouting({
                              action: "setMode",
                              distributionMode: option,
                            })
                          }
                        />
                        <span className="tm-dist-radio" aria-hidden="true" />
                        <span className="tm-dist-option-title">{title}</span>
                      </div>
                      <span className="tm-dist-option-desc">{desc}</span>
                    </label>
                  );
                })}
              </fieldset>
            </section>

            <section className="tm-dist-card">
              <div className="tm-dist-max">
                <div className="tm-dist-max-copy">
                  <label htmlFor="distributionMaxChats" className="tm-dist-title">
                    {labels.maxChatsLabel}
                  </label>
                  <p className="tm-dist-hint">{labels.maxChatsHint}</p>
                </div>
                <input
                  id="distributionMaxChats"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={50}
                  className="tm-dist-max-input"
                  value={maxOpenChats}
                  disabled={busy}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    if (!Number.isFinite(next)) return;
                    setMaxOpenChats(Math.min(50, Math.max(1, Math.round(next))));
                  }}
                  onBlur={() =>
                    void postRouting({
                      action: "setMaxOpenChats",
                      maxOpenChatsPerAgent: maxOpenChats,
                    })
                  }
                />
              </div>
            </section>
          </div>
        ) : null}

        {tab === "taxonomy" ? <TaxonomyQueue dir={dir} /> : null}

        {tab === "hours" && hours ? (
          <section className="tm-panel">
            <div className="tm-hours-head">
              <div>
                <h2 className="tm-section-title">{labels.tabHours}</h2>
                <p className="tm-desc" style={{ margin: "6px 0 0" }}>
                  {labels.hoursHint}
                </p>
              </div>
              <label className="tm-switch">
                <input
                  type="checkbox"
                  checked={hours.enabled}
                  onChange={(e) =>
                    setHours({ ...hours, enabled: e.target.checked })
                  }
                />
                {labels.hoursEnabled}
              </label>
            </div>

            <div className="tm-table-wrap tm-table-wrap--hours">
              <table className="tm-table tm-table--hours">
                <thead>
                  <tr>
                    <th scope="col">
                      {locale === "fa" ? "روز" : "Day"}
                    </th>
                    <th scope="col">
                      {locale === "fa" ? "فعال" : "Active"}
                    </th>
                    <th scope="col">
                      {locale === "fa" ? "شروع" : "Start"}
                    </th>
                    <th scope="col">
                      {locale === "fa" ? "پایان" : "End"}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {DAY_KEYS.map((day) => (
                    <tr
                      key={day}
                      className={
                        hours.days[day].enabled ? undefined : "is-disabled"
                      }
                    >
                      <td className="tm-table__day">{labels.days[day]}</td>
                      <td>
                        <label className="tm-switch tm-switch--compact">
                          <input
                            type="checkbox"
                            checked={hours.days[day].enabled}
                            aria-label={labels.days[day]}
                            onChange={(e) =>
                              setHours({
                                ...hours,
                                days: {
                                  ...hours.days,
                                  [day]: {
                                    ...hours.days[day],
                                    enabled: e.target.checked,
                                  },
                                },
                              })
                            }
                          />
                          <span>
                            {hours.days[day].enabled
                              ? locale === "fa"
                                ? "باز"
                                : "Open"
                              : locale === "fa"
                                ? "بسته"
                                : "Closed"}
                          </span>
                        </label>
                      </td>
                      <td>
                        <input
                          type="time"
                          className="tm-time-input"
                          value={hours.days[day].start}
                          disabled={!hours.days[day].enabled}
                          onChange={(e) =>
                            setHours({
                              ...hours,
                              days: {
                                ...hours.days,
                                [day]: {
                                  ...hours.days[day],
                                  start: e.target.value,
                                },
                              },
                            })
                          }
                        />
                      </td>
                      <td>
                        <input
                          type="time"
                          className="tm-time-input"
                          value={hours.days[day].end}
                          disabled={!hours.days[day].enabled}
                          onChange={(e) =>
                            setHours({
                              ...hours,
                              days: {
                                ...hours.days,
                                [day]: {
                                  ...hours.days[day],
                                  end: e.target.value,
                                },
                              },
                            })
                          }
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="tm-hours-actions">
              <button
                type="button"
                className="tm-btn tm-btn--primary"
                disabled={busy}
                onClick={() =>
                  void postRouting({
                    action: "setBusinessHours",
                    businessHours: hours,
                  })
                }
              >
                {labels.saveHours}
              </button>
            </div>
          </section>
        ) : null}
      </div>

      {(isCreating || editing) && (
        <div className="tm-drawer-backdrop" role="presentation" onClick={closeEditor}>
          <aside
            className="tm-drawer"
            role="dialog"
            aria-modal="true"
            aria-label={isCreating ? labels.addOperator : labels.edit}
            onClick={(e) => e.stopPropagation()}
          >
            <header className="tm-drawer__head">
              <h2>{isCreating ? labels.addOperator : labels.edit}</h2>
              <button type="button" className="tm-icon-btn" onClick={closeEditor} aria-label={labels.close}>
                ×
              </button>
            </header>
            <div className="tm-drawer__body">
              <label className="tm-field">
                <span>{labels.colName}</span>
                <input value={draftName} onChange={(e) => setDraftName(e.target.value)} />
              </label>
              <label className="tm-field">
                <span>{labels.colEmail}</span>
                <input
                  value={draftEmail}
                  onChange={(e) => setDraftEmail(e.target.value)}
                  placeholder="name@example.com"
                />
              </label>
              <label className="tm-field">
                <span>{labels.tabDepartments}</span>
                <select
                  value={draftDept}
                  onChange={(e) => {
                    setDraftDept(e.target.value);
                    const nextTeam = teams.find((t) => t.departmentId === e.target.value)?.id || "";
                    setDraftTeam(nextTeam);
                  }}
                >
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="tm-field">
                <span>{labels.teams}</span>
                <select value={draftTeam} onChange={(e) => setDraftTeam(e.target.value)}>
                  {draftTeams.map((team) => (
                    <option key={team.id} value={team.id}>
                      {team.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="tm-field">
                <span>{labels.role}</span>
                <select
                  value={draftRole}
                  onChange={(e) => {
                    const role = e.target.value as AgentRole;
                    setDraftRole(role);
                    setDraftAccess(accessForRole(role));
                  }}
                >
                  {AGENT_ROLES.map((role) => (
                    <option key={role} value={role}>
                      {roleLabels[role]}
                    </option>
                  ))}
                </select>
              </label>
              <p className="tm-access-hint">{labels.accessHint}</p>
              <ul className="tm-access-list">
                {ACCESS_PERMISSIONS.map((key) => (
                  <li key={key}>
                    <label>
                      <input
                        type="checkbox"
                        checked={Boolean(draftAccess[key])}
                        onChange={() =>
                          setDraftAccess((prev) => ({ ...prev, [key]: !prev[key] }))
                        }
                      />
                      <span>{accessLabels[key]}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
            <footer className="tm-drawer__foot">
              <button type="button" className="tm-btn tm-btn--ghost" onClick={closeEditor}>
                {labels.close}
              </button>
              <button
                type="button"
                className="tm-btn tm-btn--primary"
                disabled={busy || !draftName.trim() || !draftTeam}
                onClick={() => void saveMember()}
              >
                {labels.saveAccess}
              </button>
            </footer>
          </aside>
        </div>
      )}

    </div>
  );
}
