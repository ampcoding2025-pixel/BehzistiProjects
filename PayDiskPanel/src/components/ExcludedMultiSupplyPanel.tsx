"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { FaDataTable } from "@/components/FaDataTable";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import type { ExcludedMultiSupplyReportRow } from "@/lib/reports/excluded-multi-supply";

const COLS = [
  "transactionId",
  "firstName",
  "lastName",
  "nid",
  "yaraneSupplyId",
  "mostamariSupplies",
  "center",
  "city",
  "tel",
  "money",
] as const;

const TITLES: Record<(typeof COLS)[number], string> = {
  transactionId: "تراکنش",
  firstName: "نام",
  lastName: "نام خانوادگی",
  nid: "کد ملی",
  yaraneSupplyId: "محل تأمین ۲",
  mostamariSupplies: "محل تأمین مستمری",
  center: "مرکز",
  city: "شهر",
  tel: "تلفن",
  money: "مبلغ",
};

function moneyFa(n: number | null) {
  if (n == null) return "—";
  return n.toLocaleString("fa-IR");
}

export function ExcludedMultiSupplyPanel({
  initialTrId,
}: {
  initialTrId?: string;
}) {
  const [rows, setRows] = useState<ExcludedMultiSupplyReportRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [transactionId, setTransactionId] = useState(initialTrId || "");
  const [nid, setNid] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [center, setCenter] = useState("");
  const [mostamariSupplyId, setMostamariSupplyId] = useState("");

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
        if (transactionId.trim()) params.set("transactionId", transactionId.trim());
        if (nid.trim()) params.set("nid", nid.trim());
        if (firstName.trim()) params.set("firstName", firstName.trim());
        if (lastName.trim()) params.set("lastName", lastName.trim());
        if (center.trim()) params.set("center", center.trim());
        if (mostamariSupplyId) params.set("mostamariSupplyId", mostamariSupplyId);
        const res = await fetch(`/api/reports/excluded-multi-supply?${params}`);
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          setError(data.message || "بارگذاری افراد حذف‌شده ناموفق بود");
          return;
        }
        setRows((data.rows || []) as ExcludedMultiSupplyReportRow[]);
        setTotal(Number(data.total || 0));
        setTotalPages(Number(data.totalPages || 1));
        setPage(Number(data.page || 1));
      } catch {
        setError("خطای شبکه");
      } finally {
        setLoading(false);
      }
    },
    [page, q, transactionId, nid, firstName, lastName, center, mostamariSupplyId],
  );

  useEffect(() => {
    void load({ page: 1 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function resetFilters() {
    setQ("");
    setTransactionId(initialTrId || "");
    setNid("");
    setFirstName("");
    setLastName("");
    setCenter("");
    setMostamariSupplyId("");
  }

  return (
    <div className="panel p-5 space-y-4">
      <div>
        <h2 className="font-semibold text-lg">افراد حذف‌شده از محل تأمین ۲</h2>
        <p className="text-sm text-[var(--ink-soft)] leading-7 mt-1">
          ردیف‌های ذخیره‌شده در{" "}
          <span dir="ltr" className="text-xs">
            dbo.PersonsWithMultipleSupplyId
          </span>
          . این افراد مستمری ۳۷، ۴۰ یا ۴۳ دارند و از پیش‌نویس و پرداخت محل تأمین ۲ کنار گذاشته شده‌اند.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="field sm:col-span-2">
          <label htmlFor="ex-q">جستجوی کلی</label>
          <input id="ex-q" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="ex-tr">شماره تراکنش</label>
          <input
            id="ex-tr"
            value={transactionId}
            onChange={(e) => setTransactionId(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="ex-nid">کد ملی</label>
          <input id="ex-nid" value={nid} onChange={(e) => setNid(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="ex-fn">نام</label>
          <input id="ex-fn" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="ex-ln">نام خانوادگی</label>
          <input id="ex-ln" value={lastName} onChange={(e) => setLastName(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="ex-center">مرکز</label>
          <input id="ex-center" value={center} onChange={(e) => setCenter(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="ex-supply">محل تأمین مستمری</label>
          <select
            id="ex-supply"
            value={mostamariSupplyId}
            onChange={(e) => setMostamariSupplyId(e.target.value)}
          >
            <option value="">همه</option>
            <option value="37">۳۷</option>
            <option value="40">۴۰</option>
            <option value="43">۴۳</option>
          </select>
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
        <button type="button" className="btn btn-ghost" disabled={loading} onClick={resetFilters}>
          پاک کردن فیلتر
        </button>
      </div>

      {error ? <p className="text-sm text-[var(--bad)]">{error}</p> : null}

      <FaDataTable
        columns={[...COLS]}
        columnTitles={TITLES}
        rows={rows as unknown as Record<string, unknown>[]}
        empty="ردیفی یافت نشد"
        page={page}
        totalPages={totalPages}
        total={total}
        loading={loading}
        rowKey={(r) => String((r as unknown as ExcludedMultiSupplyReportRow).id)}
        onPageChange={(p) => {
          setPage(p);
          void load({ page: p });
        }}
        renderCell={(col, row) => {
          const r = row as unknown as ExcludedMultiSupplyReportRow;
          if (col === "money") return moneyFa(r.money);
          if (col === "yaraneSupplyId") return `#${r.yaraneSupplyId.toLocaleString("fa-IR")}`;
          if (col === "transactionId") {
            return (
              <Link
                href={`/request/new?family=yarane&trId=${r.transactionId}&type=2`}
                className="text-[var(--brand)]"
              >
                #{r.transactionId.toLocaleString("fa-IR")}
              </Link>
            );
          }
          return undefined;
        }}
      />
    </div>
  );
}
