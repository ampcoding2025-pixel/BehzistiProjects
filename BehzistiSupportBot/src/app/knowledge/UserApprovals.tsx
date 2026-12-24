"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocale } from "@/lib/i18n/locale";
import { AGENT_ROLES, ROLE_LABELS_EN, ROLE_LABELS_FA } from "@/lib/roles";
import type { AgentRole } from "@/lib/types";
import { CategoryAccess } from "./CategoryAccess";
import { GovPagination } from "./GovPagination";
import "./governance.css";

type DirectoryUserRow = {
  approvalStatus?: string;
  onboardingComplete?: boolean;
  departmentId?: string | null;
  requestedRole?: AgentRole | null;
  assignedRole?: AgentRole | null;
  /** When true, category ACL applies; when false, all sources. */
  aclEnforced?: boolean;
  user: {
    id: string;
    userName?: string;
    personalCode?: string;
    displayName?: string;
    email?: string;
    key: string;
  };
  agent?: {
    id: string;
    role: AgentRole;
    departmentId?: string;
  } | null;
};

type Dept = { id: string; name: string };

const PAGE_SIZE = 8;

function statusFa(status: string | undefined) {
  if (status === "approved") return "تأییدشده";
  if (status === "pending_approval") return "در انتظار راستی‌آزمایی";
  if (status === "pending_onboarding") return "در انتظار تکمیل ثبت‌نام";
  if (status === "rejected") return "ردشده";
  return status || "نامشخص";
}

function statusRank(status: string | undefined) {
  if (status === "pending_approval" || status === "pending_onboarding") return 0;
  if (status === "rejected") return 1;
  if (status === "approved") return 2;
  return 3;
}

export function UserApprovals() {
  const { dir } = useLocale();
  const rtl = dir === "rtl";
  const roleLabels = rtl ? ROLE_LABELS_FA : ROLE_LABELS_EN;

  const [tab, setTab] = useState<"users" | "categories">("users");
  const [users, setUsers] = useState<DirectoryUserRow[]>([]);
  const [departments, setDepartments] = useState<Dept[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [roleByKey, setRoleByKey] = useState<Record<string, AgentRole>>({});
  const [deptByKey, setDeptByKey] = useState<Record<string, string>>({});
  const [aclByKey, setAclByKey] = useState<Record<string, boolean>>({});
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState<"all" | "pending" | "approved" | "rejected">(
    "all",
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/users", {
        cache: "no-store",
        credentials: "include",
      });
      const raw = await res.text();
      let data: {
        error?: string;
        detail?: string;
        users?: DirectoryUserRow[];
        departments?: Dept[];
      } = {};
      if (raw.trim()) {
        try {
          data = JSON.parse(raw) as typeof data;
        } catch {
          throw new Error(
            rtl
              ? `پاسخ نامعتبر از سرور (${res.status})`
              : `Invalid server response (${res.status})`,
          );
        }
      } else if (!res.ok) {
        throw new Error(
          rtl
            ? `خطای سرور بدون جزئیات (${res.status})`
            : `Empty server error (${res.status})`,
        );
      }
      if (!res.ok) {
        throw new Error(
          data.error ||
            data.detail ||
            (rtl ? "بارگذاری کاربران ناموفق بود" : "load_failed"),
        );
      }
      const list = Array.isArray(data.users) ? data.users : [];
      setUsers(list);
      setDepartments(Array.isArray(data.departments) ? data.departments : []);
      const roles: Record<string, AgentRole> = {};
      const depts: Record<string, string> = {};
      const acls: Record<string, boolean> = {};
      for (const row of list) {
        const key = row.user?.key;
        if (!key) continue;
        roles[key] = (row.agent?.role ||
          row.assignedRole ||
          row.requestedRole ||
          "viewer") as AgentRole;
        depts[key] =
          row.departmentId ||
          row.agent?.departmentId ||
          data.departments?.[0]?.id ||
          "";
        acls[key] = Boolean(row.aclEnforced);
      }
      setRoleByKey(roles);
      setDeptByKey(depts);
      setAclByKey(acls);
    } catch (e) {
      setError(e instanceof Error ? e.message : "load_failed");
    } finally {
      setLoading(false);
    }
  }, [rtl]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setPage(1);
  }, [filter]);

  const sorted = useMemo(() => {
    const copy = [...users];
    copy.sort((a, b) => {
      const sr = statusRank(a.approvalStatus) - statusRank(b.approvalStatus);
      if (sr !== 0) return sr;
      const an = (a.user.displayName || a.user.userName || a.user.key || "").localeCompare(
        b.user.displayName || b.user.userName || b.user.key || "",
        "fa",
      );
      return an;
    });
    return copy;
  }, [users]);

  const filtered = useMemo(() => {
    if (filter === "all") return sorted;
    if (filter === "pending") {
      return sorted.filter(
        (u) =>
          u.approvalStatus === "pending_approval" ||
          u.approvalStatus === "pending_onboarding",
      );
    }
    if (filter === "approved") {
      return sorted.filter((u) => u.approvalStatus === "approved");
    }
    return sorted.filter((u) => u.approvalStatus === "rejected");
  }, [sorted, filter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = filtered.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  );

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  async function approve(key: string) {
    setBusyKey(key);
    setError(null);
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "approve_user",
          key,
          role: roleByKey[key] || "viewer",
          departmentId: deptByKey[key] || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "approve_failed");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "approve_failed");
    } finally {
      setBusyKey(null);
    }
  }

  async function reject(key: string) {
    setBusyKey(key);
    setError(null);
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "reject_user",
          key,
          reason: rtl ? "رد توسط مدیر" : "Rejected by admin",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "reject_failed");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "reject_failed");
    } finally {
      setBusyKey(null);
    }
  }

  async function toggleAcl(key: string, enforced: boolean) {
    setBusyKey(key);
    setError(null);
    setAclByKey((prev) => ({ ...prev, [key]: enforced }));
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "set_acl_enforced",
          key,
          enforced,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "acl_toggle_failed");
      setUsers((prev) =>
        prev.map((row) =>
          row.user.key === key ? { ...row, aclEnforced: enforced } : row,
        ),
      );
    } catch (e) {
      setAclByKey((prev) => ({ ...prev, [key]: !enforced }));
      setError(e instanceof Error ? e.message : "acl_toggle_failed");
    } finally {
      setBusyKey(null);
    }
  }

  if (tab === "categories") {
    return (
      <div className="ua-page" dir={dir}>
        <div className="ua-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            className="ua-tab"
            onClick={() => setTab("users")}
          >
            {rtl ? "تأیید کاربران" : "User approvals"}
          </button>
          <button
            type="button"
            role="tab"
            className="ua-tab is-active"
            aria-selected
          >
            {rtl ? "دسترسی دسته‌های دانش" : "Knowledge categories"}
          </button>
        </div>
        <CategoryAccess />
      </div>
    );
  }

  const pendingCount = users.filter(
    (u) =>
      u.approvalStatus === "pending_approval" ||
      u.approvalStatus === "pending_onboarding",
  ).length;

  return (
    <div className="kn-gov kn-gov--page ua-page" dir={dir}>
      <div className="kn-gov__inner kn-gov__inner--wide">
        <header className="kn-gov__header">
          <h1 className="kn-gov__title">
            {rtl ? "اعطای دسترسی کاربران" : "Grant user access"}
          </h1>
          <p className="kn-gov__desc">
            {rtl
              ? "کاربران ثبت‌نام‌شده و SSO پس از ثبت‌نام اینجا دیده می‌شوند. نقش و حوزه را انتخاب کنید و تأیید کنید."
              : "Local and SSO users appear here after signup. Choose role and department, then approve."}
          </p>
        </header>

        <div className="ua-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            className="ua-tab is-active"
            aria-selected
          >
            {rtl ? "تأیید کاربران" : "User approvals"}
          </button>
          <button
            type="button"
            role="tab"
            className="ua-tab"
            onClick={() => setTab("categories")}
          >
            {rtl ? "دسترسی دسته‌های دانش" : "Knowledge categories"}
          </button>
        </div>

        {error ? (
          <p className="kn-gov__desc" style={{ color: "#b91c1c" }}>
            {error}
          </p>
        ) : null}

        {loading ? (
          <p className="kn-gov__desc">
            {rtl ? "در حال بارگذاری…" : "Loading…"}
          </p>
        ) : (
          <div className="kn-gov__panel kn-gov__panel--step kn-gov__detail kn-gov__acl">
            <div className="kn-gov__section-head">
              <div>
                <h2 className="kn-gov__section-title">
                  {rtl ? "فهرست کاربران" : "Users"}
                </h2>
                <p className="kn-gov__desc">
                  {rtl
                    ? `${filtered.length.toLocaleString("fa-IR")} کاربر · ${pendingCount.toLocaleString("fa-IR")} در انتظار`
                    : `${filtered.length} users · ${pendingCount} pending`}
                </p>
              </div>
              <div className="ua-filters" role="group" aria-label={rtl ? "فیلتر وضعیت" : "Status filter"}>
                {(
                  [
                    ["all", rtl ? "همه" : "All"],
                    ["pending", rtl ? "در انتظار" : "Pending"],
                    ["approved", rtl ? "تأییدشده" : "Approved"],
                    ["rejected", rtl ? "ردشده" : "Rejected"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className={`ua-filter${filter === id ? " is-active" : ""}`}
                    aria-pressed={filter === id}
                    onClick={() => setFilter(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="kn-gov__table-wrap kn-gov__table-wrap--paged">
              <table className="kn-gov__table kn-gov__table--access ua-table">
                <thead>
                  <tr>
                    <th scope="col">{rtl ? "کاربر" : "User"}</th>
                    <th scope="col">{rtl ? "وضعیت" : "Status"}</th>
                    <th scope="col">{rtl ? "نقش" : "Role"}</th>
                    <th scope="col">{rtl ? "حوزه" : "Department"}</th>
                    <th scope="col" title={rtl ? "خاموش = همه منابع · روشن = طبق ACL" : "Off = all sources · On = category ACL"}>
                      ACL
                    </th>
                    <th scope="col" className="kn-gov__th-actions">
                      {rtl ? "اقدام" : "Actions"}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {!filtered.length ? (
                    <tr>
                      <td
                        colSpan={6}
                        style={{
                          textAlign: "center",
                          color: "#94a3b8",
                          padding: "1.5rem",
                        }}
                      >
                        {rtl ? "کاربری برای نمایش نیست." : "No users to show."}
                      </td>
                    </tr>
                  ) : (
                    pageRows.map((row) => {
                      const key = row.user.key;
                      const busy = busyKey === key;
                      const aclOn = Boolean(aclByKey[key]);
                      const canDecide =
                        row.approvalStatus === "pending_approval" ||
                        row.approvalStatus === "pending_onboarding" ||
                        row.approvalStatus === "rejected";
                      return (
                        <tr key={key}>
                          <td>
                            <div className="ua-table__user">
                              <strong className="ua-table__name">
                                {row.user.displayName ||
                                  row.user.userName ||
                                  key}
                              </strong>
                              <span className="ua-table__meta">
                                {row.user.userName
                                  ? `@${row.user.userName}`
                                  : key}
                                {row.user.email ? ` · ${row.user.email}` : ""}
                              </span>
                            </div>
                          </td>
                          <td>
                            <span
                              className={`ua-status ua-status--${row.approvalStatus || "unknown"}`}
                            >
                              {rtl
                                ? statusFa(row.approvalStatus)
                                : row.approvalStatus}
                            </span>
                          </td>
                          <td>
                            <select
                              className="ua-table__select"
                              value={roleByKey[key] || "viewer"}
                              disabled={busy}
                              aria-label={rtl ? "نقش" : "Role"}
                              onChange={(e) =>
                                setRoleByKey((prev) => ({
                                  ...prev,
                                  [key]: e.target.value as AgentRole,
                                }))
                              }
                            >
                              {AGENT_ROLES.map((r) => (
                                <option key={r} value={r}>
                                  {roleLabels[r]}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td>
                            <select
                              className="ua-table__select"
                              value={deptByKey[key] || ""}
                              disabled={busy || departments.length === 0}
                              aria-label={rtl ? "حوزه" : "Department"}
                              onChange={(e) =>
                                setDeptByKey((prev) => ({
                                  ...prev,
                                  [key]: e.target.value,
                                }))
                              }
                            >
                              {departments.length === 0 ? (
                                <option value="">
                                  {rtl ? "بدون حوزه" : "No department"}
                                </option>
                              ) : (
                                departments.map((d) => (
                                  <option key={d.id} value={d.id}>
                                    {d.name}
                                  </option>
                                ))
                              )}
                            </select>
                          </td>
                          <td>
                            <label className="ua-acl-toggle">
                              <button
                                type="button"
                                role="switch"
                                className={`ua-switch${aclOn ? " is-on" : ""}`}
                                aria-checked={aclOn}
                                disabled={busy}
                                aria-label={
                                  rtl
                                    ? aclOn
                                      ? "ACL روشن — دسترسی طبق فهرست دسته‌ها"
                                      : "ACL خاموش — دسترسی به همه منابع"
                                    : aclOn
                                      ? "ACL on — category allowlist"
                                      : "ACL off — all sources"
                                }
                                onClick={() => void toggleAcl(key, !aclOn)}
                              >
                                <span className="ua-switch__knob" />
                              </button>
                              <span className="ua-acl-toggle__label">
                                {aclOn
                                  ? rtl
                                    ? "روشن"
                                    : "On"
                                  : rtl
                                    ? "خاموش"
                                    : "Off"}
                              </span>
                            </label>
                          </td>
                          <td className="kn-gov__td-actions">
                            <div className="ua-actions">
                              {canDecide ? (
                                <>
                                  <button
                                    type="button"
                                    className="ua-btn ua-btn--approve"
                                    disabled={busy}
                                    onClick={() => void approve(key)}
                                  >
                                    {busy
                                      ? "…"
                                      : rtl
                                        ? "تأیید دسترسی"
                                        : "Approve"}
                                  </button>
                                  {row.approvalStatus !== "rejected" ? (
                                    <button
                                      type="button"
                                      className="ua-btn ua-btn--reject"
                                      disabled={busy}
                                      onClick={() => void reject(key)}
                                    >
                                      {rtl ? "رد" : "Reject"}
                                    </button>
                                  ) : null}
                                </>
                              ) : row.approvalStatus === "approved" ? (
                                <button
                                  type="button"
                                  className="ua-btn ua-btn--approve"
                                  disabled={busy}
                                  onClick={() => void approve(key)}
                                >
                                  {rtl ? "به‌روزرسانی نقش" : "Update role"}
                                </button>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {filtered.length > 0 ? (
              <GovPagination
                page={safePage}
                totalPages={totalPages}
                rtl={rtl}
                onChange={setPage}
              />
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
