"use client";

import { useEffect, useMemo, useState } from "react";
import { LoadingSpinner } from "@/components/LoadingSpinner";

type MohebRow = {
  rowNo: number;
  disketteRow?: number | null;
  fileRow?: number | null;
  partNo?: number | null;
  partRow?: number | null;
  partSize?: number | null;
  firstName: string;
  lastName: string;
  nid: string;
  sheba: string;
  account: string;
  money: number | null;
  supplyOrCenter: string;
  errorText: string;
  matched: boolean;
  label: string;
};

const PAGE_SIZE = 5;

function faNum(n: number) {
  return n.toLocaleString("fa-IR");
}

export function MohebReturnStep({
  family,
  trId,
  locked,
  onPrev,
  onNext,
}: {
  family: "mostamari" | "yarane";
  trId: number | null;
  locked?: boolean;
  onPrev: () => void;
  onNext: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [rows, setRows] = useState<MohebRow[]>([]);
  const [page, setPage] = useState(1);
  const [partSize, setPartSize] = useState(family === "mostamari" ? 20000 : 0);
  const [partNo, setPartNo] = useState(family === "mostamari" ? 1 : 0);
  const [files, setFiles] = useState<File[]>([]);
  const [previewed, setPreviewed] = useState(false);
  const [ibnScope, setIbnScope] = useState("all");
  const [nationScope, setNationScope] = useState("all");

  useEffect(() => {
    if (!trId) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(
          `/api/wizard/moheb-return?family=${family}&trId=${trId}`,
        );
        const data = await res.json().catch(() => ({}));
        if (cancelled || !res.ok || !data.ok) return;
        setRows(Array.isArray(data.rows) ? data.rows : []);
        setMessage(data.message || null);
      } catch {
        /* first visit can be empty */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [family, trId]);

  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE) || 1);
  const safePage = Math.min(page, totalPages);
  const pageRows = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return rows.slice(start, start + PAGE_SIZE);
  }, [rows, safePage]);

  async function upload(save: boolean) {
    if (!trId || busy) return;
    if (!files.length) {
      setError("ابتدا فایل‌های خطای محب را انتخاب کنید");
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(save ? "در حال ذخیره برگشتی‌ها…" : "در حال حذف ردیف‌های تکراری و تطبیق با پیش‌نویس…");
    try {
      const body = new FormData();
      body.set("family", family);
      body.set("trId", String(trId));
      for (const file of files) body.append("files", file);
      body.set("partSize", String(partSize || 0));
      body.set("partNo", String(partSize > 0 ? partNo || 0 : 0));
      body.set("ibn", ibnScope);
      body.set("nation", nationScope);
      if (save) body.set("save", "1");
      const res = await fetch("/api/wizard/moheb-return", {
        method: "POST",
        body,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        throw new Error(data.message || "بارگذاری فایل محب ناموفق بود");
      }
      setRows(Array.isArray(data.rows) ? data.rows : []);
      setMessage(data.message || null);
      setPreviewed(true);
      setPage(1);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel p-5 space-y-4">
      <h2 className="font-[family-name:var(--font-display)] text-2xl">سامانه محب</h2>
      <p className="text-sm text-[var(--ink-soft)] leading-7">
        چند فایل خطای محب را انتخاب کنید و «بارگزاری عدم تطابق از محب» را بزنید.
        ردیف‌های تکراری بین فایل‌ها حذف می‌شوند، سپس با پیش‌نویس همین تراکنش تطبیق
        داده می‌شوند و ردیف‌های نامنطبق نمایش داده می‌شوند. ذخیره فقط با «ذخیره به عنوان برگشتی»
        انجام می‌شود. اگر فایل پارت‌بندی شده باشد، پارت ۱ ردیف ۱ تا اندازه پارت است
        و پارت بعد از ردیف بعدی شروع می‌شود.
      </p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-xs space-y-1">
          <span className="text-[var(--ink-soft)]">اندازه هر پارت</span>
          <input
            type="number"
            min={0}
            className="w-full rounded-lg border border-[var(--line)] bg-transparent px-3 py-2 text-sm"
            value={partSize}
            disabled={busy || locked}
            onChange={(e) => setPartSize(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
          />
        </label>
        <label className="text-xs space-y-1">
          <span className="text-[var(--ink-soft)]">پارت فایل خطا (۰ یعنی شماره سطر سراسری)</span>
          <input
            type="number"
            min={0}
            className="w-full rounded-lg border border-[var(--line)] bg-transparent px-3 py-2 text-sm"
            value={partNo}
            disabled={busy || locked || partSize <= 0}
            onChange={(e) => setPartNo(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
          />
        </label>
        <label className="text-xs space-y-1">
          <span className="text-[var(--ink-soft)]">محدوده شبا دیسکت</span>
          <select
            className="w-full rounded-lg border border-[var(--line)] bg-transparent px-3 py-2 text-sm"
            value={ibnScope}
            disabled={busy || locked}
            onChange={(e) => setIbnScope(e.target.value)}
          >
            <option value="all">همه</option>
            <option value="with-ibn">با شبا</option>
            <option value="without-ibn">بدون شبا</option>
          </select>
        </label>
        <label className="text-xs space-y-1">
          <span className="text-[var(--ink-soft)]">ملیت دیسکت</span>
          <select
            className="w-full rounded-lg border border-[var(--line)] bg-transparent px-3 py-2 text-sm"
            value={nationScope}
            disabled={busy || locked}
            onChange={(e) => setNationScope(e.target.value)}
          >
            <option value="all">همه</option>
            <option value="iranian">ایرانی</option>
            <option value="non-iranian">غیر ایرانی</option>
          </select>
        </label>
      </div>
      {partSize > 0 ? (
        <p className="text-[11px] text-[var(--ink-soft)]">
          {partNo >= 1
            ? `پارت ${faNum(partNo)}: ردیف دیسکت ${faNum((partNo - 1) * partSize + 1)} تا ${faNum(partNo * partSize)}`
            : `شماره سطر فایل همان ردیف دیسکت است. پارت ۱ ردیف ۱ تا ${faNum(partSize)}، پارت ۲ ردیف ${faNum(partSize + 1)} تا ${faNum(partSize * 2)}.`}
        </p>
      ) : (
        <p className="text-[11px] text-[var(--ink-soft)]">
          اندازه پارت ۰ یعنی فایل یکجا بوده و شماره سطر همان ردیف دیسکت است.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="btn btn-ghost"
          disabled={locked || busy}
          onClick={onPrev}
        >
          قبلی
        </button>
        <label className={`btn btn-ghost text-sm ${!trId || locked ? "opacity-60" : ""}`}>
          انتخاب فایل‌های محب
          <input
            type="file"
            accept=".xlsx,.xls,.csv"
            multiple
            className="hidden"
            disabled={busy || !trId || locked}
            onChange={(e) => {
              setFiles(Array.from(e.target.files || []));
              setPreviewed(false);
              e.target.value = "";
            }}
          />
        </label>
        <button
          type="button"
          className="btn btn-primary text-sm"
          disabled={locked || busy || !trId || !files.length}
          onClick={() => void upload(false)}
        >
          {busy ? <LoadingSpinner size="sm" inline /> : null}
          بارگزاری عدم تطابق از محب
        </button>
        <button
          type="button"
          className="btn btn-primary text-sm"
          disabled={locked || busy || !previewed || !rows.some((r) => r.matched)}
          onClick={() => void upload(true)}
        >
          ذخیره به عنوان برگشتی
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          disabled={locked || busy}
          onClick={onNext}
        >
          ادامه به تایید نهایی
        </button>
      </div>
      {files.length ? (
        <p className="text-[11px] text-[var(--ink-soft)]">
          {files.length.toLocaleString("fa-IR")} فایل انتخاب شده: {files.map((f) => f.name).join("، ")}
        </p>
      ) : null}
      {busy ? (
        <p className="text-sm text-[var(--ink-soft)]">لطفاً صبر کنید — تطبیق فایل بزرگ ممکن است کمی طول بکشد.</p>
      ) : null}
      {error ? <p className="text-sm text-[var(--bad)]">{error}</p> : null}
      {message ? <p className="text-sm text-[var(--brand)]">{message}</p> : null}

      <div className="requests-table w-full border border-[var(--line)] rounded-xl overflow-x-auto">
        <table className="data text-xs">
          <thead>
            <tr>
              <th>ردیف</th>
              <th>شماره سطر</th>
              <th>پارت</th>
              <th>ردیف پارت</th>
              <th>نام</th>
              <th>نام خانوادگی</th>
              <th>کد ملی</th>
              <th>شبا / حساب</th>
              <th>محل / مرکز</th>
              <th>مبلغ</th>
              <th>شرح خطا</th>
              <th>برگشتی محب</th>
            </tr>
          </thead>
          <tbody>
            {pageRows.map((r) => (
              <tr key={`${r.rowNo}-${r.nid}-${r.sheba}`}>
                <td>{faNum(r.rowNo)}</td>
                <td>{r.disketteRow ? faNum(r.disketteRow) : "—"}</td>
                <td>{r.partNo ? faNum(r.partNo) : "—"}</td>
                <td>{r.partRow ? faNum(r.partRow) : "—"}</td>
                <td>{r.firstName || "—"}</td>
                <td>{r.lastName || "—"}</td>
                <td dir="ltr">{r.nid || "—"}</td>
                <td dir="ltr">{r.sheba || r.account || "—"}</td>
                <td>{r.supplyOrCenter || "—"}</td>
                <td dir="ltr">
                  {r.money == null ? "—" : faNum(r.money)}
                </td>
                <td>{r.errorText || "—"}</td>
                <td>{r.label || "—"}</td>
              </tr>
            ))}
            {!pageRows.length ? (
              <tr>
                <td colSpan={12}>پس از بارگذاری فایل خطا، ردیف‌ها اینجا نمایش داده می‌شوند</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      {rows.length ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] text-[var(--ink-soft)]">
            صفحه {faNum(safePage)} از {faNum(totalPages)} · جمع {faNum(rows.length)} ردیف
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              className="btn btn-ghost text-xs"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              قبلی
            </button>
            <button
              type="button"
              className="btn btn-ghost text-xs"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              بعدی
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
