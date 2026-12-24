"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { FaDataTable } from "@/components/FaDataTable";
import { LoadingBlock } from "@/components/LoadingSpinner";

type AllowlistRow = {
  username: string;
  displayName: string;
  role: string;
  authMode: "local" | "db";
  authModeFa: string;
  dbUserId: number | null;
  dbFound: boolean;
  dbEnabled: boolean;
  dbSource: string | null;
  dbSourceFa: string | null;
  canLogin: boolean;
};

const COLUMN_TITLES: Record<string, string> = {
  displayName: "نام نمایشی",
  username: "نام کاربری",
  role: "نقش پنل",
  authModeFa: "نحوه ورود",
  dbStatus: "وضعیت در DB",
  dbUserId: "شناسه DB",
  canLoginFa: "اجازه ورود",
  shared: "اشتراک",
  actions: "عملیات",
};

function EditIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  );
}

function AccountIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3.5 19c.6-3 2.7-4.6 5.5-4.6S14 16 14.6 19" />
      <circle cx="17" cy="9" r="2.4" />
      <path d="M16.2 14.6c2 .3 3.6 1.6 4.3 4.4" />
    </svg>
  );
}

type SharedGrantRow = {
  username: string;
  displayName: string;
  family: "yarane" | "mostamari";
  familyFa: string;
  typeId: string;
  label: string;
};

export function AccessUsersListPanel() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [users, setUsers] = useState<AllowlistRow[]>([]);
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const pageSize = 10;
  const [sharedFor, setSharedFor] = useState<AllowlistRow | null>(null);
  const [sharedRows, setSharedRows] = useState<SharedGrantRow[]>([]);
  const [sharedLoading, setSharedLoading] = useState(false);
  const [sharedError, setSharedError] = useState<string | null>(null);
  const [sharedPage, setSharedPage] = useState(1);
  const sharedPageSize = 12;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/settings/users/allowlist");
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.message || "بارگذاری ناموفق");
        return;
      }
      setUsers(data.users || []);
    } catch {
      setError("خطای شبکه");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setPage(1);
  }, [q]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return users;
    return users.filter(
      (u) =>
        u.username.toLowerCase().includes(needle) ||
        (u.displayName || "").toLowerCase().includes(needle) ||
        String(u.dbUserId || "").includes(needle) ||
        u.authModeFa.includes(needle),
    );
  }, [users, q]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const pageSlice = filtered.slice((page - 1) * pageSize, page * pageSize);

  const pageRows = pageSlice.map((u) => ({
    username: u.username,
    displayName: u.displayName || u.username,
    role: u.role === "admin" ? "ادمین" : u.role,
    authModeFa: u.authModeFa,
    dbStatus:
      u.authMode === "local"
        ? "لازم نیست"
        : !u.dbFound
          ? "یافت نشد در ۱۵۵/۱۵۷"
          : !u.dbEnabled
            ? `غیرفعال (${u.dbSourceFa || "DB"})`
            : `فعال · ${u.dbSourceFa || "DB"}`,
    dbUserId: u.dbUserId != null ? u.dbUserId : "—",
    canLoginFa: u.canLogin ? "بله" : "خیر",
    shared: u.username,
    actions: u.username,
    _user: u,
  }));

  const sharedTotalPages = Math.max(
    1,
    Math.ceil(sharedRows.length / sharedPageSize),
  );
  const sharedSlice = sharedRows.slice(
    (sharedPage - 1) * sharedPageSize,
    sharedPage * sharedPageSize,
  );

  async function openShared(user: AllowlistRow) {
    setSharedFor(user);
    setSharedRows([]);
    setSharedError(null);
    setSharedPage(1);
    setSharedLoading(true);
    try {
      const res = await fetch(
        `/api/settings/access/shared?username=${encodeURIComponent(user.username)}`,
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setSharedError(data.message || "خواندن دسترسی مشترک ناموفق");
        return;
      }
      setSharedRows(Array.isArray(data.rows) ? data.rows : []);
    } catch {
      setSharedError("خطای شبکه");
    } finally {
      setSharedLoading(false);
    }
  }

  if (loading) {
    return <LoadingBlock label="بارگذاری کاربران مجاز…" />;
  }

  return (
    <div className="space-y-4">
      <div className="panel p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="font-[family-name:var(--font-display)] text-xl">
              کاربران مجاز ورود به پنل
            </h1>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-ghost text-xs" onClick={() => void load()}>
              بروزرسانی از DB
            </button>
            <Link href="/settings/access" className="btn btn-ghost text-xs">
              دسترسی انواع دیسکت
            </Link>
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div className="field grow min-w-[12rem]">
            <label htmlFor="users-q">جستجو</label>
            <input
              id="users-q"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="نام کاربری یا نام…"
            />
          </div>
          <div className="text-sm text-[var(--ink-soft)] pb-2">
            {filtered.length.toLocaleString("fa-IR")} از{" "}
            {users.length.toLocaleString("fa-IR")} کاربر
          </div>
        </div>

        {error ? (
          <div className="rounded-xl bg-[#fde6e9] text-[var(--bad)] px-3 py-2 text-sm">
            {error}
          </div>
        ) : null}
      </div>

      <div className="panel p-4">
        <FaDataTable
          columns={[
            "displayName",
            "username",
            "role",
            "authModeFa",
            "dbStatus",
            "dbUserId",
            "canLoginFa",
            "shared",
            "actions",
          ]}
          columnTitles={COLUMN_TITLES}
          rows={pageRows}
          empty="کاربری در فهرست مجاز نیست"
          page={page}
          totalPages={totalPages}
          total={filtered.length}
          onPageChange={setPage}
          rowKey={(row) => String(row.username)}
          renderCell={(column, row) => {
            if (column === "shared") {
              const user = row._user as AllowlistRow | undefined;
              if (!user) return "—";
              const label = user.displayName || user.username;
              return (
                <button
                  type="button"
                  className="btn btn-ghost text-xs inline-flex items-center justify-center px-2"
                  title="کاربران با دسترسی مشترک"
                  aria-label={`دسترسی مشترک ${label}`}
                  onClick={() => void openShared(user)}
                >
                  <AccountIcon />
                </button>
              );
            }
            if (column === "actions") {
              const username = String(row.username || "");
              const displayName = String(row.displayName || "").trim();
              const qs = new URLSearchParams({ user: username });
              if (
                displayName &&
                displayName.toLowerCase() !== username.toLowerCase()
              ) {
                qs.set("name", displayName);
              }
              return (
                <Link
                  href={`/settings/access?${qs.toString()}`}
                  className="btn btn-ghost text-xs inline-flex items-center justify-center px-2"
                  title="ویرایش دسترسی"
                  aria-label={`ویرایش دسترسی ${displayName || username}`}
                >
                  <EditIcon />
                </Link>
              );
            }
            if (column === "displayName") {
              const name = String(row.displayName || "").trim();
              const username = String(row.username || "");
              const hasPerson =
                !!name && name.toLowerCase() !== username.toLowerCase();
              return (
                <span className={hasPerson ? "font-semibold" : undefined}>
                  {hasPerson ? name : "—"}
                </span>
              );
            }
            if (column === "canLoginFa") {
              const ok = (row._user as AllowlistRow | undefined)?.canLogin;
              return (
                <span
                  className={
                    ok ? "text-[var(--brand)] font-semibold" : "text-[var(--bad)]"
                  }
                >
                  {String(row.canLoginFa)}
                </span>
              );
            }
            if (column === "dbStatus") {
              const u = row._user as AllowlistRow | undefined;
              const bad =
                u &&
                u.authMode === "db" &&
                (!u.dbFound || !u.dbEnabled);
              return (
                <span className={bad ? "text-[var(--bad)]" : undefined}>
                  {String(row.dbStatus)}
                </span>
              );
            }
            return undefined;
          }}
        />
      </div>

      {sharedFor ? (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="shared-access-title"
          onClick={() => setSharedFor(null)}
        >
          <div
            className="w-full max-w-3xl max-h-[85vh] overflow-hidden rounded-2xl bg-white shadow-xl border border-[var(--line)] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-[var(--line)] flex items-start justify-between gap-3">
              <div>
                <h2 id="shared-access-title" className="font-semibold text-lg">
                  دسترسی مشترک
                </h2>
                <p className="text-xs text-[var(--ink-soft)] mt-1">
                  {sharedFor.displayName || sharedFor.username}
                  {" · "}
                  {sharedFor.username}
                </p>
              </div>
              <button
                type="button"
                className="btn btn-ghost text-xs"
                onClick={() => setSharedFor(null)}
              >
                بستن
              </button>
            </div>
            <div className="p-4 overflow-auto">
              {sharedError ? (
                <div className="rounded-xl bg-[#fde6e9] text-[var(--bad)] px-3 py-2 text-sm">
                  {sharedError}
                </div>
              ) : (
                <FaDataTable
                  columns={[
                    "displayName",
                    "username",
                    "familyFa",
                    "typeId",
                    "label",
                  ]}
                  columnTitles={{
                    displayName: "نام",
                    username: "نام کاربری",
                    familyFa: "خانواده",
                    typeId: "شناسه",
                    label: "نام محل تأمین",
                  }}
                  rows={sharedSlice}
                  empty="کاربر دیگری همین دسترسی را ندارد"
                  loading={sharedLoading}
                  page={sharedPage}
                  totalPages={sharedTotalPages}
                  total={sharedRows.length}
                  onPageChange={setSharedPage}
                  rowKey={(row, index) =>
                    `${row.username}:${row.familyFa}:${row.typeId}:${index}`
                  }
                />
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
