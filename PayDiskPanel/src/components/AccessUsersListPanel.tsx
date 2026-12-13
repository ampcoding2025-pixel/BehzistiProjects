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
  accessStatus: "pending" | "approved" | "rejected";
  accessStatusFa: string;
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
  accessStatusFa: "وضعیت تأیید",
  authModeFa: "نحوه ورود",
  dbStatus: "وضعیت در DB",
  actions: "اقدام",
};

export function AccessUsersListPanel() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [noteFa, setNoteFa] = useState<string | null>(null);
  const [users, setUsers] = useState<AllowlistRow[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [q, setQ] = useState("");
  const [addUsername, setAddUsername] = useState("");
  const [adding, setAdding] = useState(false);
  const [busyUser, setBusyUser] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const pageSize = 15;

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
      setNoteFa(data.noteFa || null);
      setPendingCount(Number(data.pendingCount || 0));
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

  async function addDisketteUser() {
    const username = addUsername.trim();
    if (!username) return;
    setAdding(true);
    setError(null);
    setMsg(null);
    try {
      const res = await fetch("/api/settings/users/allowlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username,
          role: "operator",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setError(data.message || "افزودن کاربر ناموفق");
        return;
      }
      setMsg(data.message || "کاربر اضافه شد");
      setAddUsername("");
      await load();
    } catch {
      setError("خطای شبکه در افزودن کاربر");
    } finally {
      setAdding(false);
    }
  }

  async function setAccessStatus(
    username: string,
    accessStatus: "approved" | "rejected" | "pending",
  ) {
    setBusyUser(username);
    setError(null);
    setMsg(null);
    try {
      const res = await fetch("/api/settings/users/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, accessStatus }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setError(data.message || "تغییر وضعیت ناموفق");
        return;
      }
      setMsg(data.message || "وضعیت به‌روز شد");
      await load();
    } catch {
      setError("خطای شبکه در تأیید کاربر");
    } finally {
      setBusyUser(null);
    }
  }

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return users;
    return users.filter(
      (u) =>
        u.username.toLowerCase().includes(needle) ||
        (u.displayName || "").toLowerCase().includes(needle) ||
        String(u.dbUserId || "").includes(needle) ||
        u.authModeFa.includes(needle) ||
        u.accessStatusFa.includes(needle),
    );
  }, [users, q]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const pageSlice = filtered.slice((page - 1) * pageSize, page * pageSize);

  const pageRows = pageSlice.map((u) => ({
    username: u.username,
    displayName: u.displayName || u.username,
    role: u.role === "admin" ? "ادمین" : u.role,
    accessStatusFa: u.accessStatusFa,
    authModeFa: u.authModeFa,
    dbStatus:
      u.authMode === "local"
        ? "لازم نیست"
        : !u.dbFound
          ? "یافت نشد در ۱۵۵/۱۵۷"
          : !u.dbEnabled
            ? `غیرفعال (${u.dbSourceFa || "DB"})`
            : `فعال · ${u.dbSourceFa || "DB"}`,
    actions: u.username,
    _user: u,
  }));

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
            <p className="text-sm text-[var(--ink-soft)] mt-1 leading-7">
              {noteFa ||
                "کاربران جدید بعد از ورود منتظر تأیید ادمین می‌مانند."}
            </p>
            {pendingCount > 0 ? (
              <p className="text-sm text-[var(--warn)] mt-1">
                {pendingCount.toLocaleString("fa-IR")} کاربر در انتظار تأیید
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-ghost text-xs"
              onClick={() => void load()}
            >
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

        <div className="flex flex-wrap items-end gap-2 rounded-xl border border-[var(--line)] bg-white/60 p-3">
          <div className="field grow min-w-[14rem]">
            <label htmlFor="users-add">افزودن کاربر دیسکت (HQ)</label>
            <input
              id="users-add"
              value={addUsername}
              onChange={(e) => setAddUsername(e.target.value)}
              placeholder="مثلاً admin-3VPiOlPv"
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void addDisketteUser();
                }
              }}
            />
          </div>
          <button
            type="button"
            className="btn btn-primary text-xs"
            disabled={adding || !addUsername.trim()}
            onClick={() => void addDisketteUser()}
          >
            {adding ? "…" : "افزودن (تأییدشده)"}
          </button>
        </div>

        {error ? (
          <div className="rounded-xl bg-[#fde6e9] text-[var(--bad)] px-3 py-2 text-sm">
            {error}
          </div>
        ) : null}
        {msg && !error ? (
          <div className="rounded-xl bg-[#e7f6ee] text-[var(--ok)] px-3 py-2 text-sm">
            {msg}
          </div>
        ) : null}
      </div>

      <div className="panel p-4">
        <FaDataTable
          columns={[
            "displayName",
            "username",
            "role",
            "accessStatusFa",
            "authModeFa",
            "dbStatus",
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
            const u = row._user as AllowlistRow | undefined;
            if (column === "accessStatusFa" && u) {
              const color =
                u.accessStatus === "pending"
                  ? "text-[var(--warn)]"
                  : u.accessStatus === "rejected"
                    ? "text-[var(--bad)]"
                    : "text-[var(--ok)]";
              return (
                <span className={`font-semibold ${color}`}>
                  {u.accessStatusFa}
                </span>
              );
            }
            if (column === "actions" && u) {
              const busy = busyUser === u.username;
              return (
                <div className="flex flex-wrap gap-1">
                  {u.accessStatus !== "approved" ? (
                    <button
                      type="button"
                      className="btn btn-primary text-[10px] px-2 py-1"
                      disabled={busy}
                      onClick={() => void setAccessStatus(u.username, "approved")}
                    >
                      تأیید
                    </button>
                  ) : null}
                  {u.accessStatus !== "rejected" ? (
                    <button
                      type="button"
                      className="btn btn-ghost text-[10px] px-2 py-1"
                      disabled={busy}
                      onClick={() => void setAccessStatus(u.username, "rejected")}
                    >
                      رد
                    </button>
                  ) : null}
                  <Link
                    href={`/settings/access?user=${encodeURIComponent(u.username)}`}
                    className="btn btn-ghost text-[10px] px-2 py-1"
                  >
                    اعطای دسترسی
                  </Link>
                </div>
              );
            }
            return undefined;
          }}
        />
      </div>
    </div>
  );
}
