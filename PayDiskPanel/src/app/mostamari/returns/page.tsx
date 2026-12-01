"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { FaDataTable } from "@/components/FaDataTable";
import { LoadingSpinner } from "@/components/LoadingSpinner";

type HoldRow = {
  id: string;
  transactionId: number;
  personId: number;
  accountNumber: string;
  nid: string | null;
  firstName: string | null;
  lastName: string | null;
  money: number | null;
  reason: string | null;
  status: string;
  heldAt: string;
  heldBy: string | null;
};

export default function MostamariReturnsPage() {
  const [rows, setRows] = useState<HoldRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [status, setStatus] = useState<"pending" | "assessed" | "all">(
    "pending",
  );
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [backend, setBackend] = useState<string>("");
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const load = useCallback(
    async (opts?: { page?: number; status?: string; q?: string }) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          action: "hold-list",
          page: String(opts?.page ?? page),
          pageSize: "30",
          status: opts?.status ?? status,
        });
        const query = opts?.q ?? q;
        if (query.trim()) params.set("q", query.trim());
        const res = await fetch(`/api/wizard/mostamari?${params}`);
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          setError(data.message || "بارگذاری ناموفق");
          return;
        }
        setRows((data.rows || []) as HoldRow[]);
        setTotal(Number(data.total || 0));
        setTotalPages(Number(data.totalPages || 1));
        setPage(Number(data.page || 1));
        setBackend(String(data.backend || ""));
        setSelected(new Set());
      } catch {
        setError("خطای شبکه");
      } finally {
        setLoading(false);
      }
    },
    [page, status, q],
  );

  useEffect(() => {
    void load({ page: 1 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function markAssessed() {
    if (!selected.size) {
      setError("حداقل یک مورد را انتخاب کنید");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/wizard/mostamari", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "hold-assess",
          ids: [...selected],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setError(data.message || "ناموفق");
        return;
      }
      setMsg(data.message || "انجام شد");
      await load();
    } catch {
      setError("خطای شبکه");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell
      crumbs={[
        { label: "پنل", href: "/" },
        { label: "مستمری", href: "/?family=mostamari" },
        { label: "برگشتی‌ها" },
      ]}
    >
      <div className="space-y-4 max-w-6xl">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="font-[family-name:var(--font-display)] text-2xl">
            برگشتی‌های مستمری (عدم پرداخت دوره)
          </h1>
          <Link href="/?family=mostamari" className="btn btn-ghost">
            بازگشت به فهرست
          </Link>
        </div>

        <div className="panel p-5 space-y-4">
          <p className="text-sm text-[var(--ink-soft)] leading-7">
            افرادی که در مرحلهٔ تایید از پرداخت این دوره کنار گذاشته شده‌اند اینجا
            می‌مانند تا بعداً بررسی و پرداخت شوند. دیسکت بانک آن‌ها را شامل نمی‌شود.
          </p>
          {backend === "pay-table" ? (
            <p className="text-xs text-[var(--ink-soft)]">
              فلگ <code>IsNotPaid</code> روی ردیف محاسبه در دیتابیس فعال (۱۵۵) —
              ۱ = عدم پرداخت، ۰ = پرداخت. جدول جداگانه نیست.
            </p>
          ) : backend === "app-db" || backend === "file" ? (
            <p className="text-xs text-[var(--ink-soft)]">
              ذخیرهٔ قدیمی — پنل را ری‌استارت کنید تا فلگ روی جدول محاسبه استفاده شود.
            </p>
          ) : null}

          <div className="flex flex-wrap gap-2 items-end">
            <div className="field min-w-[12rem] flex-1">
              <label htmlFor="ret-q">جستجو</label>
              <input
                id="ret-q"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void load({ page: 1, q });
                }}
              />
            </div>
            <div className="field">
              <label htmlFor="ret-status">وضعیت</label>
              <select
                id="ret-status"
                className="btn btn-ghost"
                value={status}
                onChange={(e) => {
                  const next = e.target.value as "pending" | "assessed" | "all";
                  setStatus(next);
                  void load({ page: 1, status: next });
                }}
              >
                <option value="pending">در انتظار بررسی</option>
                <option value="assessed">بررسی‌شده</option>
                <option value="all">همه</option>
              </select>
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
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || selected.size === 0}
              onClick={() => void markAssessed()}
            >
              علامت بررسی‌شده ({selected.size.toLocaleString("fa-IR")})
            </button>
          </div>

          {error ? <p className="text-sm text-[var(--bad)]">{error}</p> : null}
          {msg ? <p className="text-sm text-[var(--brand)]">{msg}</p> : null}

          <FaDataTable
            columns={[
              "_sel",
              "transactionId",
              "nid",
              "firstName",
              "lastName",
              "accountNumber",
              "money",
              "reason",
              "status",
              "heldAt",
              "heldBy",
            ]}
            columnTitles={{
              _sel: "انتخاب",
              transactionId: "تراکنش",
              nid: "کد ملی",
              firstName: "نام",
              lastName: "نام خانوادگی",
              accountNumber: "حساب",
              money: "مبلغ",
              reason: "علت",
              status: "وضعیت",
              heldAt: "زمان",
              heldBy: "ثبت‌کننده",
            }}
            rows={rows as unknown as Record<string, unknown>[]}
            empty="برگشتی ثبت نشده"
            page={page}
            totalPages={totalPages}
            total={total}
            loading={loading}
            rowKey={(r) => String((r as HoldRow).id)}
            onPageChange={(p) => {
              setPage(p);
              void load({ page: p });
            }}
            renderCell={(col, row) => {
              const r = row as unknown as HoldRow;
              if (col === "_sel") {
                return (
                  <input
                    type="checkbox"
                    checked={selected.has(r.id)}
                    onChange={(e) => {
                      setSelected((prev) => {
                        const next = new Set(prev);
                        if (e.target.checked) next.add(r.id);
                        else next.delete(r.id);
                        return next;
                      });
                    }}
                  />
                );
              }
              if (col === "transactionId") {
                return (
                  <Link
                    className="text-[var(--brand)] underline"
                    href={`/request/new?family=mostamari&trId=${r.transactionId}&step=approve`}
                  >
                    #{r.transactionId}
                  </Link>
                );
              }
              if (col === "status") {
                const map: Record<string, string> = {
                  pending: "در انتظار",
                  assessed: "بررسی‌شده",
                  released: "بازگشته به پرداخت",
                };
                return map[r.status] || r.status;
              }
              if (col === "heldAt") {
                try {
                  return new Date(r.heldAt).toLocaleString("fa-IR");
                } catch {
                  return r.heldAt;
                }
              }
              return undefined;
            }}
          />
        </div>

        <div className="panel p-5 space-y-3">
          <h2 className="font-semibold">برگشتی هدفمندی (پس از پرداخت)</h2>
          <p className="text-sm text-[var(--ink-soft)] leading-7">
            فرآیند ماهانهٔ فایل برگشتی هدفمندی (مبلغ منفی) جدا از جدول بالا است و هنوز
            از فایل وصل نشده است.
          </p>
        </div>
      </div>
    </AppShell>
  );
}
