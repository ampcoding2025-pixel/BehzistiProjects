"use client";

import { useEffect, useMemo, useState } from "react";
import type { DepartmentOrgNode, KnowledgeShareTarget } from "@/lib/types";
import { ROLE_LABELS_EN, ROLE_LABELS_FA } from "@/lib/roles";
import { OrgChart } from "@/components/OrgChart";

type PeopleHit = {
  type: "user";
  id: string;
  label: string;
  role?: string;
  meta?: string;
};

type DeptOption = {
  id: string;
  name: string;
  orgTree: DepartmentOrgNode[];
};

type TeamOption = {
  id: string;
  name: string;
  departmentId?: string;
};

type Props = {
  open: boolean;
  uploadId: string;
  uploadTitle: string;
  initialShares?: KnowledgeShareTarget[];
  onClose: () => void;
  onSaved?: (shares: KnowledgeShareTarget[]) => void;
  rtl?: boolean;
};

type PanelId = "people" | "org";

const ALL_SHARE: KnowledgeShareTarget = {
  type: "all",
  id: "*",
  label: "همه کاربران",
};

function roleLabel(role: string | undefined, rtl: boolean) {
  if (!role) return rtl ? "بدون نقش" : "No role";
  const key = role as keyof typeof ROLE_LABELS_FA;
  if (rtl && ROLE_LABELS_FA[key]) return ROLE_LABELS_FA[key];
  if (!rtl && ROLE_LABELS_EN[key]) return ROLE_LABELS_EN[key];
  return role;
}

export function ShareUploadModal({
  open,
  uploadId,
  uploadTitle,
  initialShares = [],
  onClose,
  onSaved,
  rtl = true,
}: Props) {
  const [panel, setPanel] = useState<PanelId>("people");
  const [q, setQ] = useState("");
  const [filterRole, setFilterRole] = useState("");
  const [filterDept, setFilterDept] = useState("");
  const [filterTeam, setFilterTeam] = useState("");
  const [people, setPeople] = useState<PeopleHit[]>([]);
  const [departments, setDepartments] = useState<DeptOption[]>([]);
  const [teams, setTeams] = useState<TeamOption[]>([]);
  const [shares, setShares] = useState<KnowledgeShareTarget[]>(() =>
    Array.isArray(initialShares) ? initialShares.filter(Boolean) : [],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [treeDeptId, setTreeDeptId] = useState("");
  const [focusNodeId, setFocusNodeId] = useState<string | null>(null);

  const shareWithAll = useMemo(
    () => shares.some((s) => s?.type === "all"),
    [shares],
  );

  useEffect(() => {
    if (!open) return;
    setShares(Array.isArray(initialShares) ? initialShares.filter(Boolean) : []);
    setQ("");
    setFilterRole("");
    setFilterDept("");
    setFilterTeam("");
    setError(null);
    setPanel("people");
    setFocusNodeId(null);
  }, [open, initialShares]);

  useEffect(() => {
    if (!open) return;
    void (async () => {
      const res = await fetch(`/api/knowledge/share?q=`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) return;
      const depts = (data.departments || []) as DeptOption[];
      setDepartments(depts);
      setTeams((data.teams || []) as TeamOption[]);
      const org =
        depts.find((d) => d.id === "dept-org") ||
        depts.find((d) => (d.orgTree || []).length > 0) ||
        depts[0];
      if (org) setTreeDeptId(org.id);
    })();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => {
      void (async () => {
        const params = new URLSearchParams({
          q,
          kind: "people",
        });
        if (filterRole) params.set("role", filterRole);
        if (filterDept) params.set("departmentId", filterDept);
        if (filterTeam) params.set("teamId", filterTeam);
        const res = await fetch(`/api/knowledge/share?${params}`, {
          cache: "no-store",
        });
        const data = await res.json();
        if (!res.ok) return;
        const rows = ((data.results || []) as Array<{
          type: string;
          id: string;
          label: string;
          role?: string;
          meta?: string;
        }>)
          .filter((r) => r.type === "user")
          .map((r) => ({
            type: "user" as const,
            id: r.id,
            label: r.label,
            role: r.role || r.meta,
            meta: r.meta,
          }));
        setPeople(rows);
      })();
    }, 140);
    return () => window.clearTimeout(t);
  }, [q, filterRole, filterDept, filterTeam, open]);

  const activeDept = useMemo(
    () => departments.find((d) => d.id === treeDeptId) || null,
    [departments, treeDeptId],
  );

  const selectedOrgIds = useMemo(
    () => shares.filter((s) => s.type === "org_node").map((s) => s.id),
    [shares],
  );

  const sharedUserCount = useMemo(
    () => shares.filter((s) => s?.type === "user").length,
    [shares],
  );

  const filteredTeams = useMemo(() => {
    if (!filterDept) return teams;
    return teams.filter((t) => t.departmentId === filterDept);
  }, [teams, filterDept]);

  // Hooks must stay above this early return (open toggles crash otherwise).
  if (!open) return null;

  function isShared(type: KnowledgeShareTarget["type"], id: string) {
    return shares.some((s) => s?.type === type && s?.id === id);
  }

  function toggleShare(target: KnowledgeShareTarget) {
    if (isShared(target.type, target.id)) {
      setShares((prev) =>
        prev.filter((s) => !(s.type === target.type && s.id === target.id)),
      );
      return;
    }
    setShares((prev) => [...prev, target]);
  }

  function togglePerson(person: PeopleHit) {
    toggleShare({
      type: "user",
      id: person.id,
      label: person.label,
    });
  }

  function toggleOrgNode(node: DepartmentOrgNode) {
    if (!activeDept) return;
    toggleShare({
      type: "org_node",
      id: node.id,
      label: `${node.name}${node.title ? ` (${node.title})` : ""}`,
      departmentId: activeDept.id,
      cascade: "subtree",
    });
  }

  function removeShare(target: KnowledgeShareTarget) {
    setShares((prev) =>
      prev.filter((s) => !(s.type === target.type && s.id === target.id)),
    );
  }

  function setShareWithAll(on: boolean) {
    if (on) {
      setShares((prev) => {
        const withoutAll = prev.filter((s) => s.type !== "all");
        return [
          {
            ...ALL_SHARE,
            label: rtl ? "همه کاربران" : "All users",
          },
          ...withoutAll,
        ];
      });
      return;
    }
    setShares((prev) => prev.filter((s) => s.type !== "all"));
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/knowledge/share", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uploadId, shares }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "share_failed");
      onSaved?.(data.item?.shares || shares);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "share_failed");
    } finally {
      setBusy(false);
    }
  }

  const typeLabel = (t: string) => {
    if (rtl) {
      if (t === "user") return "کاربر";
      if (t === "team") return "تیم";
      if (t === "department") return "حوزه";
      if (t === "org_node") return "سطح سازمانی";
      if (t === "role") return "نقش";
      if (t === "all") return "همه";
    }
    if (t === "org_node") return "org level";
    if (t === "all") return "everyone";
    return t;
  };

  return (
    <div
      className="share-modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="share-modal share-modal--people"
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-modal-title"
        dir={rtl ? "rtl" : "ltr"}
      >
        <header className="share-modal__head">
          <div className="share-modal__head-copy">
            <h2 id="share-modal-title">
              {rtl ? "اشتراک‌گذاری سند" : "Share document"}
            </h2>
            {uploadTitle ? (
              <p className="share-modal__sub">{uploadTitle}</p>
            ) : null}
          </div>
          <button type="button" className="share-modal__close" onClick={onClose}>
            ×
          </button>
        </header>

        <div className="share-modal__tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={panel === "people"}
            className={panel === "people" ? "is-active" : undefined}
            onClick={() => setPanel("people")}
          >
            {rtl ? "افراد عضو" : "Joined people"}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={panel === "org"}
            className={panel === "org" ? "is-active" : undefined}
            onClick={() => setPanel("org")}
          >
            {rtl ? "سطح سازمانی" : "Org levels"}
          </button>
        </div>

        {panel === "people" ? (
          <div className="share-modal__people-panel">
            <label className="share-modal__share-all">
              <input
                type="checkbox"
                checked={shareWithAll}
                onChange={(e) => setShareWithAll(e.target.checked)}
              />
              <span>
                {rtl
                  ? "اشتراک با همه کاربران"
                  : "Share with all users"}
              </span>
            </label>

            <label className="share-modal__search">
              <span className="share-modal__sr-only">
                {rtl ? "جستجوی افراد" : "Search people"}
              </span>
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={
                  rtl
                    ? "جستجو با نام کاربری یا نام…"
                    : "Search by username or name…"
                }
                aria-label={rtl ? "جستجوی افراد" : "Search people"}
                autoFocus
                disabled={shareWithAll}
              />
            </label>

            <div className="share-modal__filters" aria-label={rtl ? "فیلترها" : "Filters"}>
              <label>
                <span>{rtl ? "نقش" : "Role"}</span>
                <select
                  value={filterRole}
                  disabled={shareWithAll}
                  onChange={(e) => setFilterRole(e.target.value)}
                >
                  <option value="">{rtl ? "همه نقش‌ها" : "All roles"}</option>
                  {Object.entries(ROLE_LABELS_FA).map(([id, fa]) => (
                    <option key={id} value={id}>
                      {rtl ? fa : ROLE_LABELS_EN[id as keyof typeof ROLE_LABELS_EN]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>{rtl ? "حوزه" : "Department"}</span>
                <select
                  value={filterDept}
                  disabled={shareWithAll}
                  onChange={(e) => {
                    setFilterDept(e.target.value);
                    setFilterTeam("");
                  }}
                >
                  <option value="">{rtl ? "همه حوزه‌ها" : "All departments"}</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>{rtl ? "تیم" : "Team"}</span>
                <select
                  value={filterTeam}
                  disabled={shareWithAll}
                  onChange={(e) => setFilterTeam(e.target.value)}
                >
                  <option value="">{rtl ? "همه تیم‌ها" : "All teams"}</option>
                  {filteredTeams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <p className="share-modal__people-hint">
              {shareWithAll
                ? rtl
                  ? "این فایل برای همه کاربران قابل مشاهده است."
                  : "This file is visible to every user."
                : rtl
                  ? `افراد تأییدشده سامانه · اشتراک‌گذاری‌شده: ${sharedUserCount.toLocaleString("fa-IR")}`
                  : `Approved members · shared with: ${sharedUserCount}`}
            </p>

            <ul className="share-modal__people-list" role="listbox">
              {!people.length ? (
                <li className="share-modal__people-empty">
                  {rtl ? "فردی یافت نشد" : "No people found"}
                </li>
              ) : (
                people.map((person) => {
                  const on = isShared("user", person.id);
                  return (
                    <li key={person.id}>
                      <button
                        type="button"
                        role="option"
                        aria-selected={on}
                        className={`share-modal__person-row${on ? " is-shared" : ""}`}
                        onClick={() => togglePerson(person)}
                      >
                        <span
                          className={`share-modal__person-tick${on ? " is-on" : ""}`}
                          aria-hidden="true"
                        >
                          {on ? "✓" : ""}
                        </span>
                        <span className="share-modal__person-body">
                          <strong>{person.label}</strong>
                          <em>{roleLabel(person.role, rtl)}</em>
                        </span>
                        <span className="share-modal__person-state">
                          {on
                            ? rtl
                              ? "اشتراک‌گذاری شده"
                              : "Shared"
                            : rtl
                              ? "اشتراک‌گذاری"
                              : "Share"}
                        </span>
                      </button>
                    </li>
                  );
                })
              )}
            </ul>
          </div>
        ) : (
          <div className="share-modal__chart-panel">
            <OrgChart
              nodes={activeDept?.orgTree || []}
              selectedIds={selectedOrgIds}
              focusId={focusNodeId}
              rtl={rtl}
              onToggleSelect={toggleOrgNode}
              onFocusChange={setFocusNodeId}
            />
          </div>
        )}

        <div className="share-modal__selected">
          <strong>
            {rtl
              ? `دسترسی‌های انتخاب‌شده (${shares.length.toLocaleString("fa-IR")})`
              : `Selected grants (${shares.length})`}
          </strong>
          {!shares.length ? (
            <p>{rtl ? "هنوز موردی انتخاب نشده" : "Nothing selected yet"}</p>
          ) : (
            <ul className="share-modal__selected-scroll">
              {shares.map((s) => (
                <li key={`${s.type}:${s.id}`}>
                  <span>
                    <em className="share-modal__chip">{typeLabel(s.type)}</em>{" "}
                    {s.label || s.id}
                  </span>
                  <button type="button" onClick={() => removeShare(s)}>
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {error ? <p className="share-modal__error">{error}</p> : null}

        <footer className="share-modal__foot">
          <button type="button" onClick={onClose} disabled={busy}>
            {rtl ? "انصراف" : "Cancel"}
          </button>
          <button
            type="button"
            className="is-primary"
            disabled={busy}
            onClick={() => void save()}
          >
            {busy ? "…" : rtl ? "ذخیره اشتراک" : "Save sharing"}
          </button>
        </footer>
      </div>
    </div>
  );
}
