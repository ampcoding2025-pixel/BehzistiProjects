"use client";

import { useCallback, useEffect, useState } from "react";
import { FaDataTable } from "@/components/FaDataTable";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { downloadUrlAsFile } from "@/lib/browser-download";
import type { BankReturnRow } from "@/lib/reports/bank-return";

type MetaOpt = { value: string; count: number };

const COLS = [
  "accountNumber",
  "bank",
  "firstName",
  "lastName",
  "nid",
  "marhale",
  "status1",
  "money",
] as const;

const TITLES: Record<(typeof COLS)[number], string> = {
  accountNumber: "شماره حساب",
  bank: "بانک",
  firstName: "نام",
  lastName: "نام خانوادگی",
  nid: "کد ملی صاحب حساب",
  marhale: "مرحله",
  status1: "وضعیت",
  money: "مبلغ",
};

function moneyFa(n: number | null) {
  if (n == null) return "—";
  try {
    return n.toLocaleString("fa-IR");
  } catch {
    return String(n);
  }
}

export function BankReturnPanel() {
  const [rows, setRows] = useState<BankReturnRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [downloadBusy, setDownloadBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [canDownloadDraft, setCanDownloadDraft] = useState(false);

  const [q, setQ] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [bank, setBank] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [nid, setNid] = useState("");
  const [marhale, setMarhale] = useState("");
  const [status1, setStatus1] = useState("");
  const [moneyMin, setMoneyMin] = useState("");
  const [moneyMax, setMoneyMax] = useState("");

  const [banks, setBanks] = useState<MetaOpt[]>([]);
  const [statuses, setStatuses] = useState<MetaOpt[]>([]);
  const [marhales, setMarhales] = useState<MetaOpt[]>([]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/reports/bank-return?action=meta");
        const data = await res.json().catch(() => ({}));
        if (cancelled || !res.ok || !data.ok) return;
        setBanks(Array.isArray(data.banks) ? data.banks : []);
        setStatuses(Array.isArray(data.statuses) ? data.statuses : []);
        setMarhales(Array.isArray(data.marhales) ? data.marhales : []);
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const load = useCallback(
    async (opts?: { page?: number }) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          action: "list",
          page: String(opts?.page ?? page),
          pageSize: "10",
        });
        if (q.trim()) params.set("q", q.trim());
        if (accountNumber.trim())
          params.set("accountNumber", accountNumber.trim());
        if (bank.trim()) params.set("bank", bank.trim());
        if (firstName.trim()) params.set("firstName", firstName.trim());
        if (lastName.trim()) params.set("lastName", lastName.trim());
        if (nid.trim()) params.set("nid", nid.trim());
        if (marhale.trim()) params.set("marhale", marhale.trim());
        if (status1.trim()) params.set("status1", status1.trim());
        if (moneyMin.trim()) params.set("moneyMin", moneyMin.trim());
        if (moneyMax.trim()) params.set("moneyMax", moneyMax.trim());

        const res = await fetch(`/api/reports/bank-return?${params}`);
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          setError(data.message || "بارگذاری ناموفق");
          return;
        }
        setRows((data.rows || []) as BankReturnRow[]);
        setTotal(Number(data.total || 0));
        setTotalPages(Number(data.totalPages || 1));
        setPage(Number(data.page || 1));
        setCanDownloadDraft(!!data.canDownloadDraft);
      } catch {
        setError("خطای شبکه");
      } finally {
        setLoading(false);
      }
    },
    [
      page,
      q,
      accountNumber,
      bank,
      firstName,
      lastName,
      nid,
      marhale,
      status1,
      moneyMin,
      moneyMax,
    ],
  );

  useEffect(() => {
    void load({ page: 1 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function filterParams() {
    const params = new URLSearchParams({ action: "download" });
    if (q.trim()) params.set("q", q.trim());
    if (accountNumber.trim()) params.set("accountNumber", accountNumber.trim());
    if (bank.trim()) params.set("bank", bank.trim());
    if (firstName.trim()) params.set("firstName", firstName.trim());
    if (lastName.trim()) params.set("lastName", lastName.trim());
    if (nid.trim()) params.set("nid", nid.trim());
    if (marhale.trim()) params.set("marhale", marhale.trim());
    if (status1.trim()) params.set("status1", status1.trim());
    if (moneyMin.trim()) params.set("moneyMin", moneyMin.trim());
    if (moneyMax.trim()) params.set("moneyMax", moneyMax.trim());
    return params;
  }

  async function downloadDraft() {
    if (!canDownloadDraft) {
      setError("دانلود پیش‌نویس در دسترسی شما فعال نیست");
      return;
    }
    setDownloadBusy(true);
    setError(null);
    setMsg(null);
    try {
      const params = filterParams();
      await downloadUrlAsFile(
        `/api/reports/bank-return?${params}`,
        "bank-return-draft.csv",
      );
      setMsg("دانلود پیش‌نویس شروع شد");
    } catch (err) {
      setError(err instanceof Error ? err.message : "دانلود ناموفق");
    } finally {
      setDownloadBusy(false);
    }
  }

  function resetFilters() {
    setQ("");
    setAccountNumber("");
    setBank("");
    setFirstName("");
    setLastName("");
    setNid("");
    setMarhale("");
    setStatus1("");
    setMoneyMin("");
    setMoneyMax("");
  }

  return (
    <div className="panel p-5 space-y-4">
      <div>
        <h2 className="font-semibold text-lg">برگشتی بانک (BankReturn)</h2>
        <p className="text-sm text-[var(--ink-soft)] leading-7 mt-1">
          داده از{" "}
          <span dir="ltr" className="text-xs">
            DB_Mostamary.dbo.BankReturn
          </span>{" "}
          با صفحه‌بندی و فیلتر ستون‌ها.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="field sm:col-span-2">
          <label htmlFor="br-q">جستجوی کلی</label>
          <input
            id="br-q"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void load({ page: 1 });
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="br-acc">شماره حساب</label>
          <input
            id="br-acc"
            value={accountNumber}
            onChange={(e) => setAccountNumber(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="br-nid">کد ملی صاحب حساب</label>
          <input
            id="br-nid"
            value={nid}
            onChange={(e) => setNid(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="br-fn">نام</label>
          <input
            id="br-fn"
            value={firstName}
            onChange={(e) => setFirstName(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="br-ln">نام خانوادگی</label>
          <input
            id="br-ln"
            value={lastName}
            onChange={(e) => setLastName(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="br-bank">بانک</label>
          <select
            id="br-bank"
            className="btn btn-ghost w-full text-right"
            value={bank}
            onChange={(e) => setBank(e.target.value)}
          >
            <option value="">همه</option>
            {banks.map((b) => (
              <option key={b.value} value={b.value}>
                {b.value} ({b.count.toLocaleString("fa-IR")})
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="br-status">وضعیت (Status1)</label>
          <select
            id="br-status"
            className="btn btn-ghost w-full text-right"
            value={status1}
            onChange={(e) => setStatus1(e.target.value)}
          >
            <option value="">همه</option>
            {statuses.map((s) => (
              <option key={s.value} value={s.value}>
                {s.value} ({s.count.toLocaleString("fa-IR")})
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="br-marhale">مرحله</label>
          <select
            id="br-marhale"
            className="btn btn-ghost w-full text-right"
            value={marhale}
            onChange={(e) => setMarhale(e.target.value)}
          >
            <option value="">همه</option>
            {marhales.map((m) => (
              <option key={m.value} value={m.value}>
                {m.value} ({m.count.toLocaleString("fa-IR")})
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="br-min">حداقل مبلغ</label>
          <input
            id="br-min"
            inputMode="decimal"
            value={moneyMin}
            onChange={(e) => setMoneyMin(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="br-max">حداکثر مبلغ</label>
          <input
            id="br-max"
            inputMode="decimal"
            value={moneyMax}
            onChange={(e) => setMoneyMax(e.target.value)}
          />
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="btn btn-primary"
          disabled={loading}
          onClick={() => void load({ page: 1 })}
        >
          {loading ? <LoadingSpinner size="sm" inline /> : null}
          اعمال فیلتر
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          disabled={loading}
          onClick={() => {
            resetFilters();
            window.setTimeout(() => void load({ page: 1 }), 0);
          }}
        >
          پاک کردن فیلتر
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={loading || downloadBusy || !canDownloadDraft}
          title={
            canDownloadDraft
              ? "دانلود CSV پیش‌نویس با فیلتر فعلی"
              : "دانلود پیش‌نویس در دسترسی شما فعال نیست"
          }
          onClick={() => void downloadDraft()}
        >
          {downloadBusy ? <LoadingSpinner size="sm" inline /> : null}
          دانلود پیش‌نویس
        </button>
      </div>

      {error ? <p className="text-sm text-[var(--bad)]">{error}</p> : null}
      {msg ? <p className="text-sm text-[var(--brand)]">{msg}</p> : null}

      <FaDataTable
        columns={[...COLS]}
        columnTitles={TITLES}
        rows={rows as unknown as Record<string, unknown>[]}
        empty="ردیفی یافت نشد"
        page={page}
        totalPages={totalPages}
        total={total}
        loading={loading}
        rowKey={(r, i) => {
          const row = r as unknown as BankReturnRow;
          return `${row.nid || ""}-${row.accountNumber || ""}-${row.marhale || ""}-${i}`;
        }}
        onPageChange={(p) => {
          setPage(p);
          void load({ page: p });
        }}
        renderCell={(col, row) => {
          const r = row as unknown as BankReturnRow;
          if (col === "money") return moneyFa(r.money);
          return undefined;
        }}
      />
    </div>
  );
}
