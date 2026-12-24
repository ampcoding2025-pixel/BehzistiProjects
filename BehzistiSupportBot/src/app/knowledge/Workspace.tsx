"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useLocale } from "@/lib/i18n/locale";
import { ROLE_LABELS_EN, ROLE_LABELS_FA } from "@/lib/roles";
import type { AgentRole, MemberAccess } from "@/lib/types";
import "./workspace.css";

export type WorkspaceTeamMember = {
  id: string;
  name: string;
  role: AgentRole;
  isAdmin?: boolean;
  online?: boolean;
};

export type WorkspaceTeamDoc = {
  id: string;
  title: string;
  source?: string;
  status?: string;
  ownerId?: string;
  canUse?: boolean;
};

export type MeWorkspace = {
  user?: {
    displayName?: string;
    userName?: string;
    personalCode?: string;
    email?: string;
  } | null;
  directory?: {
    approvalStatus?: string;
    departmentId?: string;
    requestedDepartmentId?: string;
    assignedRole?: string;
  } | null;
  agent?: {
    id: string;
    role: AgentRole;
    departmentId: string;
    teamId: string;
  } | null;
  access?: MemberAccess | null;
  myDepartments?: Array<{ id: string; name: string; primary?: boolean }>;
  myTeams?: Array<{
    id: string;
    name: string;
    departmentName?: string;
    isAdmin?: boolean;
    linkedDepartmentNames?: string[];
    memberCount?: number;
    members?: WorkspaceTeamMember[];
    docs?: WorkspaceTeamDoc[];
    canUseFiles?: boolean;
  }>;
  bypassed?: boolean;
};

type Props = {
  me: MeWorkspace | null;
  loading?: boolean;
  canGovernance?: boolean;
  canDepartments?: boolean;
  canSettings?: boolean;
};

function statusLabel(status: string | undefined, rtl: boolean) {
  if (rtl) {
    if (status === "approved") return "تأییدشده";
    if (status === "pending_approval") return "در انتظار تأیید";
    if (status === "pending_onboarding") return "در انتظار تکمیل";
    if (status === "rejected") return "ردشده";
    return "نامشخص";
  }
  return status || "unknown";
}

function docStatusLabel(status: string | undefined, rtl: boolean) {
  if (rtl) {
    if (status === "published") return "منتشر";
    if (status === "approved") return "تأییدشده";
    if (status === "in_review") return "بازبینی";
    if (status === "draft") return "پیش‌نویس";
    return status || "—";
  }
  return status || "—";
}

export function Workspace({
  me,
  loading,
  canGovernance,
  canDepartments,
  canSettings,
}: Props) {
  const { dir } = useLocale();
  const rtl = dir === "rtl";
  const roleLabels = rtl ? ROLE_LABELS_FA : ROLE_LABELS_EN;
  const [membersFor, setMembersFor] = useState<{
    teamName: string;
    departmentName?: string;
    members: WorkspaceTeamMember[];
  } | null>(null);
  const [docsFor, setDocsFor] = useState<{
    teamName: string;
    departmentName?: string;
    docs: WorkspaceTeamDoc[];
  } | null>(null);

  const displayName =
    me?.user?.displayName ||
    me?.user?.userName ||
    (rtl ? "کاربر" : "User");
  const role = (me?.agent?.role ||
    me?.directory?.assignedRole ||
    "viewer") as AgentRole;
  const status = me?.bypassed
    ? "approved"
    : me?.directory?.approvalStatus || "pending_onboarding";
  const isAdmin = role === "admin" || Boolean(me?.bypassed);
  const teams = useMemo(() => me?.myTeams || [], [me?.myTeams]);

  if (loading) {
    return (
      <div className="ws-page" dir={dir}>
        <p className="ws-loading">{rtl ? "در حال بارگذاری…" : "Loading…"}</p>
      </div>
    );
  }

  return (
    <div className="ws-page" dir={dir}>
      <header className="ws-hero ws-hero--compact">
        <div className="ws-hero__text">
          <p className="ws-kicker">
            {rtl ? "فضای کاری من" : "My workspace"}
          </p>
          <h1 className="ws-title">{displayName}</h1>
        </div>
        <div className="ws-hero__badges">
          <span className={`ws-badge ws-badge--${status}`}>
            {statusLabel(status, rtl)}
          </span>
          <span className="ws-badge ws-badge--role">
            {roleLabels[role] || role}
          </span>
        </div>
      </header>

      {(isAdmin || canDepartments || canGovernance || canSettings) && (
        <section className="ws-admin-bar" aria-label={rtl ? "مدیریت" : "Admin"}>
          <div className="ws-admin-bar__intro">
            <h2 className="ws-admin-bar__title">
              {rtl ? "مدیریت سامانه" : "System management"}
            </h2>
            <p className="ws-admin-bar__hint">
              {rtl
                ? "از اینجا نقش‌ها، حوزه‌ها، اسناد و دسترسی‌ها را مدیریت کنید."
                : "Manage roles, domains, documents, and access from here."}
            </p>
          </div>
          <div className="ws-admin-bar__grid">
            {(isAdmin || canDepartments || canGovernance) && (
              <Link
                href="/access"
                className="ws-admin-tile ws-admin-tile--roles"
              >
                <span className="ws-admin-tile__icon" aria-hidden>
                  <svg viewBox="0 0 24 24" width="22" height="22">
                    <path
                      fill="currentColor"
                      d="M12 12a4 4 0 1 0-4-4 4 4 0 0 0 4 4zm0 2c-4 0-8 2-8 4v2h16v-2c0-2-4-4-8-4zm8.5-7.5 1.4-1.4-1.4-1.4-.7.7A3 3 0 0 0 17 3v2a1 1 0 0 1 1 1h2l.5-.5z"
                    />
                  </svg>
                </span>
                <span className="ws-admin-tile__body">
                  <strong className="ws-admin-tile__title">
                    {rtl ? "نقش‌ها و کاربران SSO" : "Roles & SSO users"}
                  </strong>
                  <span className="ws-admin-tile__desc">
                    {rtl
                      ? "تأیید کاربر، تخصیص نقش و حوزه"
                      : "Approve users, assign role and domain"}
                  </span>
                </span>
                <span className="ws-admin-tile__arrow" aria-hidden>
                  {rtl ? "←" : "→"}
                </span>
              </Link>
            )}
            {(isAdmin || canDepartments) && (
              <Link
                href="/departments?tab=departments"
                className="ws-admin-tile ws-admin-tile--domains"
              >
                <span className="ws-admin-tile__icon" aria-hidden>
                  <svg viewBox="0 0 24 24" width="22" height="22">
                    <path
                      fill="currentColor"
                      d="M3 21V7l9-4 9 4v14h-7v-6H10v6H3zm2-2h3v-4h8v4h3V8.5L12 5.2 5 8.5V19z"
                    />
                  </svg>
                </span>
                <span className="ws-admin-tile__body">
                  <strong className="ws-admin-tile__title">
                    {rtl ? "حوزه‌ها و تیم‌ها" : "Domains & teams"}
                  </strong>
                  <span className="ws-admin-tile__desc">
                    {rtl
                      ? "ساخت و ویرایش حوزه و تیم"
                      : "Create and edit domains and teams"}
                  </span>
                </span>
                <span className="ws-admin-tile__arrow" aria-hidden>
                  {rtl ? "←" : "→"}
                </span>
              </Link>
            )}
            {(isAdmin || canGovernance) && (
              <Link
                href="/knowledge"
                className="ws-admin-tile ws-admin-tile--docs"
              >
                <span className="ws-admin-tile__icon" aria-hidden>
                  <svg viewBox="0 0 24 24" width="22" height="22">
                    <path
                      fill="currentColor"
                      d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6zm1 7V3.5L19.5 9H15zM8 13h8v2H8v-2zm0 4h8v2H8v-2zm0-8h3v2H8V9z"
                    />
                  </svg>
                </span>
                <span className="ws-admin-tile__body">
                  <strong className="ws-admin-tile__title">
                    {rtl ? "اسناد بارگذاری‌شده" : "Uploaded documents"}
                  </strong>
                  <span className="ws-admin-tile__desc">
                    {rtl
                      ? "بارگذاری، بازبینی، تأیید و انتشار"
                      : "Upload, review, approve, publish"}
                  </span>
                </span>
                <span className="ws-admin-tile__arrow" aria-hidden>
                  {rtl ? "←" : "→"}
                </span>
              </Link>
            )}
            {(isAdmin || canSettings) && (
              <Link
                href="/settings"
                className="ws-admin-tile ws-admin-tile--settings"
              >
                <span className="ws-admin-tile__icon" aria-hidden>
                  <svg viewBox="0 0 24 24" width="22" height="22">
                    <path
                      fill="currentColor"
                      d="M19.14 12.94a7.43 7.43 0 0 0 .05-.94 7.43 7.43 0 0 0-.05-.94l2.03-1.58a.5.5 0 0 0 .12-.64l-1.92-3.32a.5.5 0 0 0-.6-.22l-2.39.96a7.1 7.1 0 0 0-1.63-.94l-.36-2.54A.5.5 0 0 0 13.9 2h-3.8a.5.5 0 0 0-.49.42l-.36 2.54c-.58.23-1.12.54-1.63.94l-2.39-.96a.5.5 0 0 0-.6.22L2.71 8.48a.5.5 0 0 0 .12.64L4.86 10.7a7.43 7.43 0 0 0-.05.94c0 .32.02.63.05.94L2.83 14.16a.5.5 0 0 0-.12.64l1.92 3.32a.5.5 0 0 0 .6.22l2.39-.96c.5.4 1.05.71 1.63.94l.36 2.54a.5.5 0 0 0 .49.42h3.8a.5.5 0 0 0 .49-.42l.36-2.54c.58-.23 1.12-.54 1.63-.94l2.39.96a.5.5 0 0 0 .6-.22l1.92-3.32a.5.5 0 0 0-.12-.64l-2.03-1.58zM12 15.5A3.5 3.5 0 1 1 15.5 12 3.5 3.5 0 0 1 12 15.5z"
                    />
                  </svg>
                </span>
                <span className="ws-admin-tile__body">
                  <strong className="ws-admin-tile__title">
                    {rtl ? "تنظیمات" : "Settings"}
                  </strong>
                  <span className="ws-admin-tile__desc">
                    {rtl ? "تنظیمات هوش و سامانه" : "AI and system settings"}
                  </span>
                </span>
                <span className="ws-admin-tile__arrow" aria-hidden>
                  {rtl ? "←" : "→"}
                </span>
              </Link>
            )}
          </div>
        </section>
      )}

      <section className="ws-domains">
        <h2>{rtl ? "حوزه‌های عضو شده" : "Joined domains"}</h2>
        {!me?.myDepartments?.length ? (
          <p className="ws-muted">
            {rtl ? "حوزه‌ای ثبت نشده است." : "No domains yet."}
          </p>
        ) : (
          <ul className="ws-domain-chips">
            {me.myDepartments.map((d) => (
              <li key={d.id}>
                {d.name}
                {d.primary ? (
                  <span className="ws-chip">{rtl ? "اصلی" : "Primary"}</span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="ws-card ws-card--wide ws-teams-panel">
        <div className="ws-teams-head">
          <h2>{rtl ? "تیم‌های من" : "My teams"}</h2>
          <span className="ws-chip">{teams.length}</span>
        </div>
        {!teams.length ? (
          <p className="ws-muted">
            {rtl ? "هنوز عضوی از تیمی نیستید." : "You are not on a team yet."}
          </p>
        ) : (
          <div className="ws-table-wrap">
            <table className="ws-table">
              <thead>
                <tr>
                  <th scope="col">{rtl ? "حوزه / اداره" : "Department"}</th>
                  <th scope="col">{rtl ? "نام تیم" : "Team name"}</th>
                  <th scope="col">{rtl ? "اعضا" : "Members"}</th>
                  <th scope="col">
                    {rtl ? "اسناد بارگذاری‌شده" : "Uploaded documents"}
                  </th>
                </tr>
              </thead>
              <tbody>
                {teams.map((team) => {
                  const members = team.members || [];
                  const docs = (team.docs || []).filter(
                    (d) => d.canUse !== false,
                  );
                  const canUse = team.canUseFiles !== false;
                  return (
                    <tr key={team.id}>
                      <td>
                        <strong>{team.departmentName || "—"}</strong>
                        {team.linkedDepartmentNames?.length ? (
                          <span className="ws-meta">
                            {rtl ? "مرتبط: " : "Linked: "}
                            {team.linkedDepartmentNames.join(
                              rtl ? "، " : ", ",
                            )}
                          </span>
                        ) : null}
                      </td>
                      <td>
                        <strong>{team.name}</strong>
                        <span className="ws-meta">
                          {team.isAdmin
                            ? rtl
                              ? "مدیر تیم"
                              : "Team admin"
                            : rtl
                              ? "عضو"
                              : "Member"}
                        </span>
                      </td>
                      <td>
                        <div className="ws-cell-members">
                          <span>{members.length || team.memberCount || 0}</span>
                          <button
                            type="button"
                            className="ws-eye-btn"
                            title={
                              rtl
                                ? "مشاهده اعضا و نقش‌ها"
                                : "View members & roles"
                            }
                            aria-label={
                              rtl
                                ? "مشاهده اعضا و نقش‌ها"
                                : "View members & roles"
                            }
                            disabled={!members.length}
                            onClick={() =>
                              setMembersFor({
                                teamName: team.name,
                                departmentName: team.departmentName,
                                members,
                              })
                            }
                          >
                            <svg
                              viewBox="0 0 24 24"
                              width="18"
                              height="18"
                              aria-hidden
                            >
                              <path
                                fill="currentColor"
                                d="M12 5c-5 0-9.27 3.11-11 7 1.73 3.89 6 7 11 7s9.27-3.11 11-7c-1.73-3.89-6-7-11-7zm0 12a5 5 0 1 1 0-10 5 5 0 0 1 0 10zm0-2.5A2.5 2.5 0 1 0 12 9a2.5 2.5 0 0 0 0 5z"
                              />
                            </svg>
                          </button>
                        </div>
                      </td>
                      <td>
                        {!canUse ? (
                          <span className="ws-muted">
                            {rtl ? "بدون دسترسی" : "No access"}
                          </span>
                        ) : (
                          <div className="ws-cell-docs">
                            <span>{docs.length}</span>
                            <button
                              type="button"
                              className="ws-eye-btn"
                              title={
                                rtl
                                  ? "مشاهده اسناد بارگذاری‌شده"
                                  : "View uploaded documents"
                              }
                              aria-label={
                                rtl
                                  ? "مشاهده اسناد بارگذاری‌شده"
                                  : "View uploaded documents"
                              }
                              disabled={!docs.length}
                              onClick={() =>
                                setDocsFor({
                                  teamName: team.name,
                                  departmentName: team.departmentName,
                                  docs,
                                })
                              }
                            >
                              <svg
                                viewBox="0 0 24 24"
                                width="18"
                                height="18"
                                aria-hidden
                              >
                                <path
                                  fill="currentColor"
                                  d="M12 5c-5 0-9.27 3.11-11 7 1.73 3.89 6 7 11 7s9.27-3.11 11-7c-1.73-3.89-6-7-11-7zm0 12a5 5 0 1 1 0-10 5 5 0 0 1 0 10zm0-2.5A2.5 2.5 0 1 0 12 9a2.5 2.5 0 0 0 0 5z"
                                />
                              </svg>
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {membersFor ? (
        <div
          className="ws-modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMembersFor(null);
          }}
        >
          <div
            className="ws-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ws-members-title"
          >
            <header className="ws-modal__head">
              <h3 id="ws-members-title">
                {rtl ? "اعضای تیم" : "Team members"} — {membersFor.teamName}
              </h3>
              <button type="button" onClick={() => setMembersFor(null)}>
                ×
              </button>
            </header>
            <div className="ws-table-wrap">
              <table className="ws-table">
                <thead>
                  <tr>
                    <th>{rtl ? "نام" : "Name"}</th>
                    <th>{rtl ? "نقش" : "Role"}</th>
                    <th>{rtl ? "مدیر تیم" : "Team admin"}</th>
                    <th>{rtl ? "وضعیت" : "Status"}</th>
                  </tr>
                </thead>
                <tbody>
                  {membersFor.members.map((m) => (
                    <tr key={m.id}>
                      <td>{m.name}</td>
                      <td>{roleLabels[m.role] || m.role}</td>
                      <td>{m.isAdmin ? (rtl ? "بله" : "Yes") : rtl ? "خیر" : "No"}</td>
                      <td>
                        {m.online
                          ? rtl
                            ? "آنلاین"
                            : "Online"
                          : rtl
                            ? "آفلاین"
                            : "Offline"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}

      {docsFor ? (
        <div
          className="ws-modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDocsFor(null);
          }}
        >
          <div
            className="ws-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ws-docs-title"
          >
            <header className="ws-modal__head">
              <h3 id="ws-docs-title">
                {rtl ? "اسناد بارگذاری‌شده" : "Uploaded documents"} —{" "}
                {docsFor.teamName}
              </h3>
              <button type="button" onClick={() => setDocsFor(null)}>
                ×
              </button>
            </header>
            <div className="ws-table-wrap">
              <table className="ws-table">
                <thead>
                  <tr>
                    <th>{rtl ? "عنوان" : "Title"}</th>
                    <th>{rtl ? "نوع" : "Type"}</th>
                    <th>{rtl ? "وضعیت" : "Status"}</th>
                  </tr>
                </thead>
                <tbody>
                  {docsFor.docs.map((d) => (
                    <tr key={d.id}>
                      <td>
                        <Link href="/governance">{d.title}</Link>
                      </td>
                      <td>{d.source || "—"}</td>
                      <td>{docStatusLabel(d.status, rtl)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
