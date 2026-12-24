"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { FaDataTable } from "@/components/FaDataTable";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { PersianDatePicker } from "@/components/PersianDatePicker";
import type { MohebReturnReportRow } from "@/lib/reports/moheb-returns";

const COLS = [
  "transactionId",
  "removedFromTransactionId",
  "family",
  "firstName",
  "lastName",
  "nid",
  "sheba",
  "money",
  "errorText",
  "label",
  "resolveStatus",
  "resolveNote",
] as const;

const TITLES: Record<(typeof COLS)[number], string> = {
  transactionId: "تراکنش",
  removedFromTransactionId: "حذف‌شده از تراکنش",
  family: "خانواده",
  firstName: "نام",
  lastName: "نام خانوادگی",
  nid: "کد ملی",
  sheba: "شبا / حساب",
  money: "مبلغ",
  errorText: "شرح خطا",
  label: "برچسب",
  resolveStatus: "وضعیت رفع",
  resolveNote: "یادداشت رفع",
};

function moneyFa(n: number | null) {
  if (n == null) return "—";
  return n.toLocaleString("fa-IR");
}

export function MohebReturnsPanel({
  initialTrId,
  initialFamily,
}: {
  initialTrId?: string;
  initialFamily?: string;
}) {
  const [rows, setRows] = useState<MohebReturnReportRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [canResolve, setCanResolve] = useState(false);

  const [q, setQ] = useState("");
  const [family, setFamily] = useState(initialFamily || "");
  const [transactionId, setTransactionId] = useState(initialTrId || "");
  const [nid, setNid] = useState("");
  const [sheba, setSheba] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [errorText, setErrorText] = useState("");
  const [matched, setMatched] = useState("");
  const [resolveStatus, setResolveStatus] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [drafts, setDrafts] = useState<Record<number, { trId: string; note: string }>>({});

  const load = useCallback(
    async (opts?: { page?: number }) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          page: String(opts?.page ?? page),
          pageSize: "10",
        });
        if (q.trim()) params.set("q", q.trim());
        if (family) params.set("family", family);
        if (transactionId.trim()) params.set("transactionId", transactionId.trim());
        if (nid.trim()) params.set("nid", nid.trim());
        if (sheba.trim()) params.set("sheba", sheba.trim());
        if (firstName.trim()) params.set("firstName", firstName.trim());
        if (lastName.trim()) params.set("lastName", lastName.trim());
        if (errorText.trim()) params.set("errorText", errorText.trim());
        if (matched) params.set("matched", matched);
        if (resolveStatus) params.set("resolveStatus", resolveStatus);
        if (dateFrom) params.set("dateFrom", dateFrom);
        if (dateTo) params.set("dateTo", dateTo);
        const res = await fetch(`/api/reports/moheb-returns?${params}`);
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          setError(data.message || "بارگذاری برگشتی محب ناموفق بود");
          return;
        }
        const next = (data.rows || []) as MohebReturnReportRow[];
        setRows(next);
        setTotal(Number(data.total || 0));
        setTotalPages(Number(data.totalPages || 1));
        setPage(Number(data.page || 1));
        setCanResolve(!!data.canResolve);
        const nextDrafts: Record<number, { trId: string; note: string }> = {};
        for (const row of next) {
          nextDrafts[row.id] = {
            trId: row.transactionId ? String(row.transactionId) : "",
            note: row.resolveNote || "",
          };
        }
        setDrafts(nextDrafts);
      } catch {
        setError("خطای شبکه");
      } finally {
        setLoading(false);
      }
    },
    [
      page,
      q,
      family,
      transactionId,
      nid,
      sheba,
      firstName,
      lastName,
      errorText,
      matched,
      resolveStatus,
      dateFrom,
      dateTo,
    ],
  );

  useEffect(() => {
    void load({ page: 1 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function resetFilters() {
    setQ("");
    setFamily(initialFamily || "");
    setTransactionId(initialTrId || "");
    setNid("");
    setSheba("");
    setFirstName("");
    setLastName("");
    setErrorText("");
    setMatched("");
    setResolveStatus("");
    setDateFrom("");
    setDateTo("");
  }

  async function saveRow(row: MohebReturnReportRow, resolve: boolean) {
    const draft = drafts[row.id] || {
      trId: row.transactionId ? String(row.transactionId) : "",
      note: row.resolveNote,
    };
    setSavingId(row.id);
    setError(null);
    setMsg(null);
    try {
      const res = await fetch("/api/reports/moheb-returns", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: row.id,
          ...(Number(draft.trId) > 0 ? { transactionId: Number(draft.trId) } : {}),
          resolveStatus: resolve ? "resolved" : row.resolveStatus === "resolved" ? "open" : row.resolveStatus,
          resolveNote: draft.note,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setError(data.message || "ذخیره ناموفق بود");
        return;
      }
      setMsg(resolve ? "رفع این برگشتی ثبت شد" : "تراکنش این ردیف ذخیره شد");
      await load({ page });
    } catch {
      setError("خطای شبکه");
    } finally {
      setSavingId(null);
    }
  }

  return (
    <div className="panel p-5 space-y-4">
      <div>
        <h2 className="font-semibold text-lg">برگشتی‌های محب</h2>
        <p className="text-sm text-[var(--ink-soft)] leading-7 mt-1">
          ردیف‌های ذخیره‌شده در{" "}
          <span dir="ltr" className="text-xs">
            dbo.PayedMohebReturn
          </span>
          . ردیف وصل‌نشده از تراکنش جدا می‌شود و شماره همان تراکنش در ستون حذف‌شده می‌ماند تا بعدا مشخص شود به کدام تراکنش تعلق دارد. شماره تراکنش را می‌توان اصلاح کرد و بعد از پیگیری، ردیف را رفع‌شده علامت زد.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="field sm:col-span-2">
          <label htmlFor="mr-q">جستجوی کلی</label>
          <input id="mr-q" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="mr-family">خانواده</label>
          <select id="mr-family" value={family} onChange={(e) => setFamily(e.target.value)}>
            <option value="">همه</option>
            <option value="yarane">یارانه</option>
            <option value="mostamari">مستمری</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="mr-tr">شماره تراکنش</label>
          <input
            id="mr-tr"
            value={transactionId}
            onChange={(e) => setTransactionId(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="mr-nid">کد ملی</label>
          <input id="mr-nid" value={nid} onChange={(e) => setNid(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="mr-sheba">شبا یا حساب</label>
          <input id="mr-sheba" value={sheba} onChange={(e) => setSheba(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="mr-fn">نام</label>
          <input id="mr-fn" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="mr-ln">نام خانوادگی</label>
          <input id="mr-ln" value={lastName} onChange={(e) => setLastName(e.target.value)} />
        </div>
        <div className="field sm:col-span-2">
          <label htmlFor="mr-err">شرح خطا</label>
          <input id="mr-err" value={errorText} onChange={(e) => setErrorText(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="mr-matched">تطبیق</label>
          <select id="mr-matched" value={matched} onChange={(e) => setMatched(e.target.value)}>
            <option value="">همه</option>
            <option value="yes">تطبیق شده</option>
            <option value="no">تطبیق نشده</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="mr-resolve">وضعیت رفع</label>
          <select
            id="mr-resolve"
            value={resolveStatus}
            onChange={(e) => setResolveStatus(e.target.value)}
          >
            <option value="">همه</option>
            <option value="open">باز</option>
            <option value="resolved">رفع شده</option>
          </select>
        </div>
        <PersianDatePicker id="mr-from" label="از تاریخ" value={dateFrom} onChange={setDateFrom} />
        <PersianDatePicker id="mr-to" label="تا تاریخ" value={dateTo} onChange={setDateTo} />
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
        <button type="button" className="btn btn-ghost" disabled={loading} onClick={resetFilters}>
          پاک کردن فیلتر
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
        rowKey={(r) => String((r as unknown as MohebReturnReportRow).id)}
        onPageChange={(p) => {
          setPage(p);
          void load({ page: p });
        }}
        renderCell={(col, row) => {
          const r = row as unknown as MohebReturnReportRow;
          if (col === "money") return moneyFa(r.money);
          if (col === "family") return r.family === "yarane" ? "یارانه" : "مستمری";
          if (col === "sheba") return r.sheba || r.account || "—";
          if (col === "resolveStatus") return r.resolveStatus === "resolved" ? "رفع شده" : "باز";
          if (col === "transactionId") {
            if (!r.transactionId) return "—";
            const href =
              r.family === "yarane"
                ? `/request/new?family=yarane&trId=${r.transactionId}`
                : `/request/new?family=mostamari&trId=${r.transactionId}`;
            return (
              <Link href={href} className="text-[var(--brand)]">
                #{r.transactionId.toLocaleString("fa-IR")}
              </Link>
            );
          }
          if (col === "removedFromTransactionId") {
            if (!r.removedFromTransactionId) return "—";
            return `#${r.removedFromTransactionId.toLocaleString("fa-IR")}`;
          }
          return undefined;
        }}
      />

      {canResolve && rows.length ? (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold">تراکنش و رفع ردیف‌های همین صفحه</h3>
          {rows.map((row) => {
            const draft = drafts[row.id] || {
              trId: row.transactionId ? String(row.transactionId) : "",
              note: "",
            };
            return (
              <div
                key={row.id}
                className="grid gap-2 rounded-xl border border-[var(--line)] p-3 sm:grid-cols-[8rem_8rem_1fr_auto_auto]"
              >
                <div className="text-xs text-[var(--ink-soft)] self-center">
                  {row.firstName} {row.lastName}
                </div>
                <input
                  aria-label={`تراکنش ردیف ${row.id}`}
                  value={draft.trId}
                  onChange={(e) =>
                    setDrafts((prev) => ({
                      ...prev,
                      [row.id]: { ...draft, trId: e.target.value },
                    }))
                  }
                />
                <input
                  aria-label={`یادداشت رفع ردیف ${row.id}`}
                  placeholder="یادداشت رفع"
                  value={draft.note}
                  onChange={(e) =>
                    setDrafts((prev) => ({
                      ...prev,
                      [row.id]: { ...draft, note: e.target.value },
                    }))
                  }
                />
                <button
                  type="button"
                  className="btn btn-ghost text-xs"
                  disabled={savingId === row.id}
                  onClick={() => void saveRow(row, false)}
                >
                  ذخیره تراکنش
                </button>
                <button
                  type="button"
                  className="btn btn-primary text-xs"
                  disabled={savingId === row.id}
                  onClick={() => void saveRow(row, row.resolveStatus !== "resolved")}
                >
                  {row.resolveStatus === "resolved" ? "بازگشایی" : "رفع شد"}
                </button>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
