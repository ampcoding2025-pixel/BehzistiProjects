"use client";

import { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { FaDataTable } from "@/components/FaDataTable";
import { LoadingSpinner } from "@/components/LoadingSpinner";

type Row = Record<string, unknown>;

const OUTCOME_FA: Record<string, string> = {
  success: "موفق",
  bad_password: "رمز نادرست",
  not_allowlisted: "خارج از لیست",
  db_unreachable: "خطای دیتابیس HQ",
  missing_fields: "فیلد ناقص",
};

export default function LoginAuditPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [username, setUsername] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (opts?: { page?: number; username?: string; pageSize?: number }) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          page: String(opts?.page ?? page),
          pageSize: String(opts?.pageSize ?? pageSize),
        });
        const u = opts?.username ?? username;
        if (u.trim()) params.set("username", u.trim());
        const res = await fetch(`/api/settings/login-audit?${params}`);
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          setError(data.message || "بارگذاری ناموفق");
          return;
        }
        setRows((data.rows || []) as Row[]);
        setPage(Number(data.page || 1));
        setTotalPages(Number(data.totalPages || 1));
        setTotal(Number(data.total || 0));
      } catch {
        setError("خطای شبکه");
      } finally {
        setLoading(false);
      }
    },
    [page, pageSize, username],
  );

  useEffect(() => {
    void load({ page: 1 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <AppShell
      crumbs={[
        { label: "پنل", href: "/" },
        { label: "تنظیمات", href: "/settings/access" },
        { label: "ورودها" },
      ]}
    >
      <div className="space-y-4 max-w-6xl">
        <h1 className="font-[family-name:var(--font-display)] text-2xl">
          ردیابی ورود کاربران
        </h1>
        <p className="text-sm text-[var(--ink-soft)] leading-7">
          هر تلاش ورود (موفق یا ناموفق) با IP، سیستم‌عامل، مرورگر و دستگاه در دیتابیس
          برنامه ثبت می‌شود.
        </p>

        <div className="panel p-5 space-y-4">
          <div className="flex flex-wrap gap-2 items-end">
            <div className="field min-w-[12rem] flex-1">
              <label htmlFor="audit-user">نام کاربری</label>
              <input
                id="audit-user"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void load({ page: 1, username });
                }}
              />
            </div>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={loading}
              onClick={() => void load({ page: 1 })}
            >
              {loading ? <LoadingSpinner size="sm" inline /> : null}
              بارگذاری
            </button>
            <label className="flex items-center gap-2 text-sm text-[var(--ink-soft)]">
              <span>تعداد در صفحه</span>
              <select
                className="ui-select w-[5.5rem]"
                value={pageSize}
                disabled={loading}
                aria-label="تعداد در صفحه"
                onChange={(e) => {
                  const next = Number(e.target.value) || 10;
                  setPageSize(next);
                  setPage(1);
                  void load({ page: 1, pageSize: next });
                }}
              >
                {[10, 20, 40, 50].map((n) => (
                  <option key={n} value={n}>
                    {n.toLocaleString("fa-IR")}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {error ? <p className="text-sm text-[var(--bad)]">{error}</p> : null}

          <FaDataTable
            columns={[
              "At",
              "Username",
              "Outcome",
              "IpAddress",
              "OsFamily",
              "DeviceFamily",
              "BrowserFamily",
              "UserAgent",
            ]}
            columnTitles={{
              At: "زمان",
              Username: "کاربر",
              Outcome: "نتیجه",
              IpAddress: "IP",
              OsFamily: "سیستم‌عامل",
              DeviceFamily: "دستگاه",
              BrowserFamily: "مرورگر",
              UserAgent: "User-Agent",
            }}
            rows={rows}
            empty="رویدادی نیست"
            page={page}
            totalPages={totalPages}
            total={total}
            loading={loading}
            onPageChange={(p) => {
              setPage(p);
              void load({ page: p });
            }}
            renderCell={(col, row) => {
              if (col === "At") {
                try {
                  return new Date(String(row.At)).toLocaleString("fa-IR");
                } catch {
                  return String(row.At ?? "—");
                }
              }
              if (col === "Outcome") {
                const o = String(row.Outcome || "");
                return OUTCOME_FA[o] || o;
              }
              if (col === "UserAgent") {
                const s = String(row.UserAgent || "");
                return s.length > 48 ? `${s.slice(0, 48)}…` : s || "—";
              }
              return undefined;
            }}
          />
        </div>
      </div>
    </AppShell>
  );
}
