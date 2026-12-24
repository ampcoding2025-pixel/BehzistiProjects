"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { PersianDatePicker } from "@/components/PersianDatePicker";
import { TablePager } from "@/components/TablePager";
import {
  gregorianToJalali,
  jalaliMonthLength,
  shamsiToIso,
} from "@/lib/shamsi";

type MonthRow = {
  trId: number;
  title: string;
  date: string | null;
  dateShamsi: string;
  creator: string;
  registrar: string;
  status: "draft" | "approved";
  statusFa: string;
  family: "yarane" | "mostamari";
  familyFa: string;
};

type ColumnKey =
  | "familyFa"
  | "trId"
  | "title"
  | "dateShamsi"
  | "statusFa"
  | "creator";

const COLUMNS: Array<{ key: ColumnKey; title: string }> = [
  { key: "familyFa", title: "نوع" },
  { key: "trId", title: "شماره تراکنش" },
  { key: "title", title: "عنوان" },
  { key: "dateShamsi", title: "تاریخ" },
  { key: "statusFa", title: "وضعیت" },
  { key: "creator", title: "ایجادکننده" },
];

const PAGE_SIZE = 10;

function currentMonthRange() {
  const now = new Date();
  const j = gregorianToJalali(now.getFullYear(), now.getMonth() + 1, now.getDate());
  return {
    from: shamsiToIso(j.jy, j.jm, 1),
    to: shamsiToIso(j.jy, j.jm, jalaliMonthLength(j.jy, j.jm)),
  };
}

function cellText(row: MonthRow, key: ColumnKey) {
  if (key === "trId") return String(row.trId);
  return String(row[key] ?? "");
}

function compareRows(a: MonthRow, b: MonthRow, key: ColumnKey, dir: "asc" | "desc") {
  const sign = dir === "asc" ? 1 : -1;
  if (key === "trId") return (a.trId - b.trId) * sign;
  if (key === "dateShamsi") {
    return String(a.date || "").localeCompare(String(b.date || "")) * sign;
  }
  return cellText(a, key).localeCompare(cellText(b, key), "fa") * sign;
}

function txnHref(row: MonthRow) {
  if (row.family === "mostamari") {
    return `/request/new?family=mostamari&trId=${row.trId}`;
  }
  return `/request/new?trId=${row.trId}`;
}

function SortIcon({ active, dir }: { active: boolean; dir: "asc" | "desc" }) {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden>
      <path
        d="M7 2.2 4.2 5.4h5.6L7 2.2Z"
        fill="currentColor"
        opacity={!active || dir === "asc" ? 1 : 0.28}
      />
      <path
        d="M7 11.8 9.8 8.6H4.2L7 11.8Z"
        fill="currentColor"
        opacity={!active || dir === "desc" ? 1 : 0.28}
      />
    </svg>
  );
}

export function YaraneSchedulePanel() {
  const initialRange = useMemo(() => currentMonthRange(), []);
  const [from, setFrom] = useState(initialRange.from);
  const [to, setTo] = useState(initialRange.to);
  const [appliedFrom, setAppliedFrom] = useState(initialRange.from);
  const [appliedTo, setAppliedTo] = useState(initialRange.to);
  const [periodLabel, setPeriodLabel] = useState("");
  const [rows, setRows] = useState<MonthRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [sortKey, setSortKey] = useState<ColumnKey>("trId");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [filters, setFilters] = useState<Partial<Record<ColumnKey, string>>>({});

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const params = new URLSearchParams({
          view: "month",
          from: appliedFrom,
          to: appliedTo,
        });
        const res = await fetch(`/api/settings/yarane-schedule?${params}`);
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok || !data.ok) {
          setError(data.message || "بارگذاری تراکنش‌های بازه ناموفق");
          setRows([]);
          return;
        }
        setPeriodLabel(String(data.monthLabel || ""));
        setRows(Array.isArray(data.rows) ? data.rows : []);
        setFilters({});
        setPage(1);
      } catch {
        if (!cancelled) {
          setError("خطای شبکه");
          setRows([]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [appliedFrom, appliedTo]);

  function rowPasses(row: MonthRow, except?: ColumnKey) {
    for (const col of COLUMNS) {
      if (col.key === except) continue;
      const selected = filters[col.key];
      if (!selected) continue;
      if (cellText(row, col.key) !== selected) return false;
    }
    return true;
  }

  const filtered = useMemo(() => {
    const next = rows.filter((row) => rowPasses(row));
    next.sort((a, b) => compareRows(a, b, sortKey, sortDir));
    return next;
  }, [rows, filters, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  function toggleSort(key: ColumnKey) {
    if (sortKey === key) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir(key === "trId" || key === "dateShamsi" ? "desc" : "asc");
    }
    setPage(1);
  }

  function setColumnFilter(key: ColumnKey, value: string) {
    setFilters((prev) => {
      const next = { ...prev };
      if (!value) delete next[key];
      else next[key] = value;
      return next;
    });
    setPage(1);
  }

  function choicesFor(key: ColumnKey) {
    const seen = new Set<string>();
    for (const row of rows) {
      if (!rowPasses(row, key)) continue;
      seen.add(cellText(row, key));
    }
    const selected = filters[key];
    if (selected) seen.add(selected);
    return [...seen].sort((a, b) => a.localeCompare(b, "fa"));
  }

  function applyPeriod() {
    if (!from || !to) {
      setError("تاریخ شروع و پایان را انتخاب کنید");
      return;
    }
    if (from > to) {
      setError("تاریخ شروع باید قبل از تاریخ پایان باشد");
      return;
    }
    setAppliedFrom(from);
    setAppliedTo(to);
  }

  const activeFilterCount = COLUMNS.filter((col) => filters[col.key]).length;

  return (
    <div className="space-y-3">
      <div>
        <h2 className="font-semibold">تراکنش‌های {periodLabel || "ماه جاری"}</h2>
        <p className="text-sm text-[var(--ink-soft)] leading-7">
          پیش‌نویس و تاییدشده بازه انتخابی، یارانه و مستمری. شماره تراکنش را بزنید تا
          همان تراکنش باز شود. فیلتر هر ستون در فهرست کشویی است و آیکن کنار آن مرتب می‌کند.
        </p>
      </div>

      <div className="date-range-row">
        <PersianDatePicker
          id="period-from"
          label="از تاریخ"
          value={from}
          onChange={setFrom}
          allowClear={false}
        />
        <PersianDatePicker
          id="period-to"
          label="تا تاریخ"
          value={to}
          onChange={setTo}
          allowClear={false}
        />
        <button
          type="button"
          className="btn btn-primary"
          disabled={loading}
          onClick={applyPeriod}
        >
          نمایش بازه
        </button>
      </div>

      {error ? <p className="text-sm text-[var(--bad)]">{error}</p> : null}
      {activeFilterCount ? (
        <button
          type="button"
          className="btn btn-ghost text-xs"
          onClick={() => {
            setFilters({});
            setPage(1);
          }}
        >
          پاک کردن فیلترها ({activeFilterCount.toLocaleString("fa-IR")})
        </button>
      ) : null}

      <TablePager
        page={safePage}
        totalPages={totalPages}
        total={filtered.length}
        loading={loading}
        onPageChange={setPage}
      />

      <div className="requests-table w-full border border-[var(--line)] rounded-xl overflow-x-auto">
        <table className="data">
          <thead>
            <tr>
              {COLUMNS.map((col) => {
                const sorted = sortKey === col.key;
                const choices = choicesFor(col.key);
                return (
                  <th key={col.key} className="align-top">
                    <div className="col-head">
                      <select
                        className={`ui-select${filters[col.key] ? " is-filtered" : ""}`}
                        aria-label={col.title}
                        value={filters[col.key] || ""}
                        onChange={(e) => setColumnFilter(col.key, e.target.value)}
                      >
                        <option value="">{col.title}</option>
                        {choices.map((value) => (
                          <option key={value || "—"} value={value}>
                            {col.key === "trId"
                              ? `#${Number(value).toLocaleString("fa-IR")}`
                              : value || "—"}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className={`col-sort${sorted ? " is-active" : ""}`}
                        onClick={() => toggleSort(col.key)}
                        title={
                          sorted
                            ? sortDir === "asc"
                              ? "مرتب‌سازی نزولی"
                              : "مرتب‌سازی صعودی"
                            : "مرتب‌سازی"
                        }
                        aria-label={`مرتب‌سازی ${col.title}`}
                        aria-pressed={sorted}
                      >
                        <SortIcon active={sorted} dir={sortDir} />
                      </button>
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={COLUMNS.length} className="text-center py-8">
                  در حال بارگذاری…
                </td>
              </tr>
            ) : pageRows.length === 0 ? (
              <tr>
                <td colSpan={COLUMNS.length} className="text-center py-8">
                  موردی با این فیلتر نیست
                </td>
              </tr>
            ) : (
              pageRows.map((row) => (
                <tr key={`${row.family}-${row.trId}`}>
                  <td>{row.familyFa}</td>
                  <td>
                    <Link
                      href={txnHref(row)}
                      className="font-semibold text-[var(--brand)]"
                    >
                      #{row.trId.toLocaleString("fa-IR")}
                    </Link>
                  </td>
                  <td>{row.title || "—"}</td>
                  <td>{row.dateShamsi}</td>
                  <td
                    className={
                      row.status === "approved"
                        ? "text-[var(--brand)] font-semibold"
                        : "text-[#a15c00] font-semibold"
                    }
                  >
                    {row.statusFa}
                  </td>
                  <td>{row.creator}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <TablePager
        page={safePage}
        totalPages={totalPages}
        total={filtered.length}
        loading={loading}
        onPageChange={setPage}
      />
    </div>
  );
}
