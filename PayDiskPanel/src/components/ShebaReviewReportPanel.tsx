"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { FaDataTable } from "@/components/FaDataTable";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { PersianDatePicker } from "@/components/PersianDatePicker";
import type { ShebaReviewKind, ShebaReviewReportRow } from "@/lib/reports/sheba-reviews";

const PRE_COLS = [
  "transactionId",
  "family",
  "title",
  "nid",
  "sheba",
  "reason",
  "solution",
  "resolveStatus",
  "resolveNote",
] as const;

const SAYAH_COLS = [
  "transactionId",
  "family",
  "title",
  "nid",
  "sheba",
  "label",
  "stayedMismatch",
  "reason",
  "solution",
  "resolveStatus",
  "resolveNote",
] as const;

const TITLES: Record<string, string> = {
  transactionId: "تراکنش",
  family: "خانواده",
  title: "مرکز / شخص",
  nid: "شناسه",
  sheba: "شبا",
  label: "برچسب",
  stayedMismatch: "مغایرت مانده",
  reason: "علت",
  solution: "راه‌حل",
  resolveStatus: "وضعیت رفع",
  resolveNote: "یادداشت رفع",
};

export function ShebaReviewReportPanel({
  kind,
  initialTrId,
  initialFamily,
}: {
  kind: ShebaReviewKind;
  initialTrId?: string;
  initialFamily?: string;
}) {
  const sayah = kind === "sayah";
  const api = sayah ? "/api/reports/sayah-mismatch" : "/api/reports/sheba-preprocess";
  const tableName = sayah ? "dbo.SayahMismatch" : "dbo.ShebaPreprocess";
  const heading = sayah ? "یافته‌های سیاح" : "ایرادهای پیش‌پردازش شبا";
  const cols = sayah ? [...SAYAH_COLS] : [...PRE_COLS];

  const [rows, setRows] = useState<ShebaReviewReportRow[]>([]);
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
  const [title, setTitle] = useState("");
  const [nid, setNid] = useState("");
  const [sheba, setSheba] = useState("");
  const [reason, setReason] = useState("");
  const [label, setLabel] = useState("");
  const [stayed, setStayed] = useState("");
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
        if (title.trim()) params.set("title", title.trim());
        if (nid.trim()) params.set("nid", nid.trim());
        if (sheba.trim()) params.set("sheba", sheba.trim());
        if (reason.trim()) params.set("reason", reason.trim());
        if (sayah && label.trim()) params.set("label", label.trim());
        if (sayah && stayed) params.set("stayed", stayed);
        if (resolveStatus) params.set("resolveStatus", resolveStatus);
        if (dateFrom) params.set("dateFrom", dateFrom);
        if (dateTo) params.set("dateTo", dateTo);
        const res = await fetch(`${api}?${params}`);
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          setError(data.message || "بارگذاری گزارش ناموفق بود");
          return;
        }
        const next = (data.rows || []) as ShebaReviewReportRow[];
        setRows(next);
        setTotal(Number(data.total || 0));
        setTotalPages(Number(data.totalPages || 1));
        setPage(Number(data.page || 1));
        setCanResolve(!!data.canResolve);
        const nextDrafts: Record<number, { trId: string; note: string }> = {};
        for (const row of next) {
          nextDrafts[row.id] = {
            trId: String(row.transactionId || ""),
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
      api,
      page,
      q,
      family,
      transactionId,
      title,
      nid,
      sheba,
      reason,
      label,
      stayed,
      resolveStatus,
      dateFrom,
      dateTo,
      sayah,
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
    setTitle("");
    setNid("");
    setSheba("");
    setReason("");
    setLabel("");
    setStayed("");
    setResolveStatus("");
    setDateFrom("");
    setDateTo("");
  }

  async function saveRow(row: ShebaReviewReportRow, resolve: boolean) {
    const draft = drafts[row.id] || { trId: String(row.transactionId), note: row.resolveNote };
    setSavingId(row.id);
    setError(null);
    setMsg(null);
    try {
      const res = await fetch(api, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: row.id,
          transactionId: Number(draft.trId),
          family: row.family || undefined,
          resolveStatus: resolve ? "resolved" : row.resolveStatus === "resolved" ? "open" : row.resolveStatus,
          resolveNote: draft.note,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setError(data.message || "ذخیره ناموفق بود");
        return;
      }
      setMsg(resolve ? "رفع این ردیف ثبت شد" : "تراکنش این ردیف ذخیره شد");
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
        <h2 className="font-semibold text-lg">{heading}</h2>
        <p className="text-sm text-[var(--ink-soft)] leading-7 mt-1">
          ردیف‌های ذخیره‌شده در{" "}
          <span dir="ltr" className="text-xs">
            {tableName}
          </span>
          . شماره تراکنش و خانواده همراه هر ردیف ذخیره می‌شود و می‌توان آن را اصلاح کرد.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="field sm:col-span-2">
          <label htmlFor={`${kind}-q`}>جستجوی کلی</label>
          <input id={`${kind}-q`} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor={`${kind}-family`}>خانواده</label>
          <select id={`${kind}-family`} value={family} onChange={(e) => setFamily(e.target.value)}>
            <option value="">همه</option>
            <option value="yarane">یارانه</option>
            <option value="mostamari">مستمری</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor={`${kind}-tr`}>شماره تراکنش</label>
          <input
            id={`${kind}-tr`}
            value={transactionId}
            onChange={(e) => setTransactionId(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor={`${kind}-title`}>مرکز یا شخص</label>
          <input id={`${kind}-title`} value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor={`${kind}-nid`}>شناسه</label>
          <input id={`${kind}-nid`} value={nid} onChange={(e) => setNid(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor={`${kind}-sheba`}>شبا</label>
          <input id={`${kind}-sheba`} value={sheba} onChange={(e) => setSheba(e.target.value)} />
        </div>
        <div className="field sm:col-span-2">
          <label htmlFor={`${kind}-reason`}>علت یا راه‌حل</label>
          <input id={`${kind}-reason`} value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
        {sayah ? (
          <>
            <div className="field">
              <label htmlFor={`${kind}-label`}>برچسب</label>
              <input id={`${kind}-label`} value={label} onChange={(e) => setLabel(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor={`${kind}-stayed`}>مغایرت مانده</label>
              <select id={`${kind}-stayed`} value={stayed} onChange={(e) => setStayed(e.target.value)}>
                <option value="">همه</option>
                <option value="yes">مانده</option>
                <option value="no">رفع شده در سیاح</option>
              </select>
            </div>
          </>
        ) : null}
        <div className="field">
          <label htmlFor={`${kind}-resolve`}>وضعیت رفع</label>
          <select
            id={`${kind}-resolve`}
            value={resolveStatus}
            onChange={(e) => setResolveStatus(e.target.value)}
          >
            <option value="">همه</option>
            <option value="open">باز</option>
            <option value="resolved">رفع شده</option>
          </select>
        </div>
        <PersianDatePicker id={`${kind}-from`} label="از تاریخ" value={dateFrom} onChange={setDateFrom} />
        <PersianDatePicker id={`${kind}-to`} label="تا تاریخ" value={dateTo} onChange={setDateTo} />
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
        columns={cols}
        columnTitles={TITLES}
        rows={rows as unknown as Record<string, unknown>[]}
        empty="ردیفی یافت نشد"
        page={page}
        totalPages={totalPages}
        total={total}
        loading={loading}
        rowKey={(r) => String((r as unknown as ShebaReviewReportRow).id)}
        onPageChange={(p) => {
          setPage(p);
          void load({ page: p });
        }}
        renderCell={(col, row) => {
          const r = row as unknown as ShebaReviewReportRow;
          if (col === "family") {
            if (r.family === "yarane") return "یارانه";
            if (r.family === "mostamari") return "مستمری";
            return "—";
          }
          if (col === "title") return r.title ? `${r.centerId} · ${r.title}` : r.centerId || "—";
          if (col === "stayedMismatch") return r.stayedMismatch ? "بله" : "خیر";
          if (col === "resolveStatus") return r.resolveStatus === "resolved" ? "رفع شده" : "باز";
          if (col === "transactionId") {
            if (!r.family) return `#${r.transactionId.toLocaleString("fa-IR")}`;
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
          return undefined;
        }}
      />

      {canResolve && rows.length ? (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold">تراکنش و رفع ردیف‌های همین صفحه</h3>
          {rows.map((row) => {
            const draft = drafts[row.id] || { trId: String(row.transactionId), note: "" };
            return (
              <div
                key={row.id}
                className="grid gap-2 rounded-xl border border-[var(--line)] p-3 sm:grid-cols-[10rem_8rem_1fr_auto_auto]"
              >
                <div className="text-xs text-[var(--ink-soft)] self-center">
                  {row.title || row.centerId}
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
