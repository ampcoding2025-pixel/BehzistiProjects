"use client";

import { useEffect, useState } from "react";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { TablePager } from "@/components/TablePager";
import { formatShamsiDisplay, isoToShamsi } from "@/lib/shamsi";

type Family = "mostamari" | "yarane";

type PersonRow = {
  personId: number;
  firstName: string;
  lastName: string;
  nid: string;
  supplyCount: number;
};

type PaymentRow = {
  id: number;
  family: Family;
  transactionId: number;
  supplyId: number;
  supplyName: string;
  amount: number | null;
  periodDate: string | null;
  registeredAt: string | null;
};

type SupplyNameRow = {
  family: Family;
  supplyId: number;
  supplyName: string;
};

function familyLabel(family: Family) {
  return family === "yarane" ? "یارانه" : "مستمری";
}

function ListIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <path d="M8 7h12M8 12h12M8 17h12" />
      <path d="M4 7h.01M4 12h.01M4 17h.01" />
    </svg>
  );
}

function MoneyIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="6" width="18" height="12" rx="2" />
      <circle cx="12" cy="12" r="2.5" />
      <path d="M7 12h.01M17 12h.01" />
    </svg>
  );
}

function shamsi(iso: string | null) {
  if (!iso) return "—";
  const parts = isoToShamsi(iso);
  return parts ? formatShamsiDisplay(parts.jy, parts.jm, parts.jd) : iso;
}

function money(n: number | null) {
  if (n == null || !Number.isFinite(n)) return "—";
  return n.toLocaleString("fa-IR");
}

export function MultiSupplyPeopleReportPanel() {
  const [nid, setNid] = useState("");
  const [name, setName] = useState("");
  const [appliedNid, setAppliedNid] = useState("");
  const [appliedName, setAppliedName] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [rows, setRows] = useState<PersonRow[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [db, setDb] = useState("");

  const [supplyPerson, setSupplyPerson] = useState<PersonRow | null>(null);
  const [supplyRows, setSupplyRows] = useState<SupplyNameRow[]>([]);
  const [supplyLoading, setSupplyLoading] = useState(false);
  const [supplyError, setSupplyError] = useState<string | null>(null);

  const [payPerson, setPayPerson] = useState<PersonRow | null>(null);
  const [payPage, setPayPage] = useState(1);
  const [payPageSize, setPayPageSize] = useState(10);
  const [payRows, setPayRows] = useState<PaymentRow[]>([]);
  const [payTotal, setPayTotal] = useState(0);
  const [payTotalPages, setPayTotalPages] = useState(1);
  const [payLoading, setPayLoading] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    const qs = new URLSearchParams({
      page: String(page),
      pageSize: String(pageSize),
    });
    if (appliedNid) qs.set("nid", appliedNid);
    if (appliedName) qs.set("name", appliedName);
    void fetch(`/api/reports/multi-supply?${qs}`)
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok || !data.ok) {
          throw new Error(data.message || "خواندن گزارش ناموفق بود");
        }
        setRows(Array.isArray(data.rows) ? data.rows : []);
        setTotal(Number(data.total) || 0);
        setTotalPages(Math.max(1, Number(data.totalPages) || 1));
        setDb(String(data.db || ""));
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setRows([]);
          setError(err instanceof Error ? err.message : String(err));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [page, pageSize, appliedNid, appliedName]);

  useEffect(() => {
    if (!supplyPerson) return;
    let cancelled = false;
    setSupplyLoading(true);
    setSupplyError(null);
    const qs = new URLSearchParams({
      view: "supplies",
      personId: String(supplyPerson.personId),
    });
    void fetch(`/api/reports/multi-supply?${qs}`)
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok || !data.ok) {
          throw new Error(data.message || "خواندن محل تأمین ناموفق بود");
        }
        setSupplyRows(Array.isArray(data.rows) ? data.rows : []);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setSupplyRows([]);
          setSupplyError(err instanceof Error ? err.message : String(err));
        }
      })
      .finally(() => {
        if (!cancelled) setSupplyLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [supplyPerson]);

  useEffect(() => {
    if (!payPerson) return;
    let cancelled = false;
    setPayLoading(true);
    setPayError(null);
    const qs = new URLSearchParams({
      view: "payments",
      personId: String(payPerson.personId),
      page: String(payPage),
      pageSize: String(payPageSize),
    });
    void fetch(`/api/reports/multi-supply?${qs}`)
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok || !data.ok) {
          throw new Error(data.message || "خواندن پرداخت‌ها ناموفق بود");
        }
        setPayRows(Array.isArray(data.rows) ? data.rows : []);
        setPayTotal(Number(data.total) || 0);
        setPayTotalPages(Math.max(1, Number(data.totalPages) || 1));
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setPayRows([]);
          setPayError(err instanceof Error ? err.message : String(err));
        }
      })
      .finally(() => {
        if (!cancelled) setPayLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [payPerson, payPage, payPageSize]);

  function applyFilters() {
    setAppliedNid(nid.trim());
    setAppliedName(name.trim());
    setPage(1);
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-[var(--ink-soft)] leading-7">
        افرادی که در بیش از یک محل تأمین آمده‌اند. اگر فرد هم در مستمری و هم در
        یارانه باشد، آیکن فهرست کد و نام محل‌های تأمین هر دو را نشان می‌دهد و
        آیکن پرداخت، تاریخ، نوع، محل تأمین و مبلغ هر پرداخت را نشان می‌دهد.
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs space-y-1">
          <span className="text-[var(--ink-soft)]">کد ملی</span>
          <input
            className="w-40 rounded-lg border border-[var(--line)] bg-transparent px-3 py-2 text-sm"
            value={nid}
            onChange={(e) => setNid(e.target.value)}
          />
        </label>
        <label className="text-xs space-y-1">
          <span className="text-[var(--ink-soft)]">نام</span>
          <input
            className="w-44 rounded-lg border border-[var(--line)] bg-transparent px-3 py-2 text-sm"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <button type="button" className="btn btn-primary text-sm" onClick={applyFilters}>
          جستجو
        </button>
      </div>
      {db ? <p className="text-xs text-[var(--ink-soft)]">{db}</p> : null}
      {error ? <p className="text-sm text-[var(--bad)]">{error}</p> : null}
      <div className="requests-table w-full border border-[var(--line)] rounded-xl overflow-x-auto">
        <table className="data text-xs">
          <thead>
            <tr>
              <th>ردیف</th>
              <th>نام</th>
              <th>نام خانوادگی</th>
              <th>کد ملی</th>
              <th>محل تأمین</th>
              <th>پرداخت‌ها</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={row.personId}>
                <td>{((page - 1) * pageSize + i + 1).toLocaleString("fa-IR")}</td>
                <td>{row.firstName || "—"}</td>
                <td>{row.lastName || "—"}</td>
                <td dir="ltr">{row.nid || "—"}</td>
                <td>
                  <button
                    type="button"
                    className="btn btn-ghost text-xs inline-flex items-center justify-center px-2"
                    title="محل‌های تأمین"
                    aria-label={`محل‌های تأمین ${row.firstName} ${row.lastName}`}
                    onClick={() => setSupplyPerson(row)}
                  >
                    <ListIcon />
                  </button>
                </td>
                <td>
                  <button
                    type="button"
                    className="btn btn-ghost text-xs inline-flex items-center justify-center px-2"
                    title="پرداخت‌ها"
                    aria-label={`پرداخت‌های ${row.firstName} ${row.lastName}`}
                    onClick={() => {
                      setPayPerson(row);
                      setPayPage(1);
                      setPayPageSize(10);
                    }}
                  >
                    <MoneyIcon />
                  </button>
                </td>
              </tr>
            ))}
            {!rows.length ? (
              <tr>
                <td colSpan={6}>
                  {loading ? "در حال بارگذاری…" : "فردی با چند محل تأمین پیدا نشد"}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <TablePager
        page={page}
        totalPages={totalPages}
        total={total}
        loading={loading}
        onPageChange={setPage}
        pageSize={pageSize}
        onPageSizeChange={(next) => {
          setPageSize(next);
          setPage(1);
        }}
      />

      {supplyPerson ? (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="multi-supply-list-title"
          onClick={() => setSupplyPerson(null)}
        >
          <div
            className="w-full max-w-2xl max-h-[85vh] overflow-hidden rounded-2xl bg-white shadow-xl border border-[var(--line)] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-[var(--line)] flex items-start justify-between gap-3">
              <div>
                <h2 id="multi-supply-list-title" className="font-semibold text-lg">
                  محل‌های تأمین
                </h2>
                <p className="text-xs text-[var(--ink-soft)] mt-1">
                  {supplyPerson.firstName} {supplyPerson.lastName}
                  {supplyPerson.nid ? ` · ${supplyPerson.nid}` : ""}
                </p>
              </div>
              <button
                type="button"
                className="btn btn-ghost text-sm"
                onClick={() => setSupplyPerson(null)}
              >
                بستن
              </button>
            </div>
            <div className="p-4 space-y-3 overflow-auto">
              {supplyError ? <p className="text-sm text-[var(--bad)]">{supplyError}</p> : null}
              {supplyLoading ? <LoadingSpinner label="بارگذاری محل تأمین…" size="sm" /> : null}
              <div className="requests-table w-full border border-[var(--line)] rounded-xl overflow-x-auto">
                <table className="data text-xs">
                  <thead>
                    <tr>
                      <th>نوع</th>
                      <th>کد محل تأمین</th>
                      <th>نام محل تأمین</th>
                    </tr>
                  </thead>
                  <tbody>
                    {supplyRows.map((row) => (
                      <tr key={`${row.family}-${row.supplyId}`}>
                        <td>{familyLabel(row.family)}</td>
                        <td>{row.supplyId.toLocaleString("fa-IR")}</td>
                        <td>{row.supplyName || "—"}</td>
                      </tr>
                    ))}
                    {!supplyRows.length && !supplyLoading ? (
                      <tr>
                        <td colSpan={3}>محل تأمینی برای این فرد پیدا نشد</td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {payPerson ? (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="multi-supply-pay-title"
          onClick={() => setPayPerson(null)}
        >
          <div
            className="w-full max-w-4xl max-h-[85vh] overflow-hidden rounded-2xl bg-white shadow-xl border border-[var(--line)] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-[var(--line)] flex items-start justify-between gap-3">
              <div>
                <h2 id="multi-supply-pay-title" className="font-semibold text-lg">
                  پرداخت‌ها
                </h2>
                <p className="text-xs text-[var(--ink-soft)] mt-1">
                  {payPerson.firstName} {payPerson.lastName}
                  {payPerson.nid ? ` · ${payPerson.nid}` : ""}
                </p>
              </div>
              <button
                type="button"
                className="btn btn-ghost text-sm"
                onClick={() => setPayPerson(null)}
              >
                بستن
              </button>
            </div>
            <div className="p-4 space-y-3 overflow-auto">
              {payError ? <p className="text-sm text-[var(--bad)]">{payError}</p> : null}
              {payLoading ? <LoadingSpinner label="بارگذاری پرداخت‌ها…" size="sm" /> : null}
              <div className="requests-table w-full border border-[var(--line)] rounded-xl overflow-x-auto">
                <table className="data text-xs">
                  <thead>
                    <tr>
                      <th>نوع</th>
                      <th>تاریخ دوره</th>
                      <th>تاریخ ثبت</th>
                      <th>کد محل تأمین</th>
                      <th>نام محل تأمین</th>
                      <th>مبلغ</th>
                      <th>تراکنش</th>
                    </tr>
                  </thead>
                  <tbody>
                    {payRows.map((row) => (
                      <tr key={`${row.family}-${row.id}`}>
                        <td>{familyLabel(row.family)}</td>
                        <td>{shamsi(row.periodDate)}</td>
                        <td>{shamsi(row.registeredAt)}</td>
                        <td>{row.supplyId ? row.supplyId.toLocaleString("fa-IR") : "—"}</td>
                        <td>{row.supplyName || "—"}</td>
                        <td dir="ltr">{money(row.amount)}</td>
                        <td>{row.transactionId ? row.transactionId.toLocaleString("fa-IR") : "—"}</td>
                      </tr>
                    ))}
                    {!payRows.length && !payLoading ? (
                      <tr>
                        <td colSpan={7}>پرداختی برای این فرد پیدا نشد</td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
              <TablePager
                page={payPage}
                totalPages={payTotalPages}
                total={payTotal}
                loading={payLoading}
                onPageChange={setPayPage}
                pageSize={payPageSize}
                pageSizeLabel="تعداد پرداخت در صفحه"
                compactPageSize
                onPageSizeChange={(next) => {
                  setPayPageSize(next);
                  setPayPage(1);
                }}
              />
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
