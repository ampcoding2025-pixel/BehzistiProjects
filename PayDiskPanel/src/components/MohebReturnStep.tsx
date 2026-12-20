"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { TablePager } from "@/components/TablePager";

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
  resolveStatus?: string;
  province?: string;
  tel?: string;
  address?: string;
  email?: string;
  reviewStep?: string;
};

function contactText(row: MohebRow) {
  const parts = [row.tel, row.email, row.address]
    .map((part) => String(part || "").trim())
    .filter((part) => {
      if (!part || part === "0" || part === "-" || part.toLowerCase() === "null") return false;
      const digits = part.replace(/\D/g, "");
      return !(digits.length >= 6 && /^(\d)\1+$/.test(digits) && !part.includes("@"));
    });
  return parts.join(" · ") || "—";
}

const PAGE_SIZE = 5;

function faNum(n: number) {
  return n.toLocaleString("fa-IR");
}

export function MohebReturnStep({
  family,
  trId,
  locked,
  standalone,
  onPrev,
  onNext,
  cancelButton,
  confirmLabel = "ادامه به تایید نهایی",
  confirmBlocked = false,
  deferLiveExclude = false,
  downloadButton,
}: {
  family: "mostamari" | "yarane";
  trId: number | null;
  locked?: boolean;
  /** Inquiry tab: show the Moheb step without wizard navigation. */
  standalone?: boolean;
  onPrev: () => void;
  onNext: () => void;
  cancelButton?: ReactNode;
  confirmLabel?: string;
  confirmBlocked?: boolean;
  /** Wizard confirm excludes saved Moheb rows; do not prompt during save. */
  deferLiveExclude?: boolean;
  downloadButton?: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [rows, setRows] = useState<MohebRow[]>([]);
  const [savedRows, setSavedRows] = useState<MohebRow[]>([]);
  const [savedPage, setSavedPage] = useState(1);
  const [page, setPage] = useState(1);
  const [partSize, setPartSize] = useState(family === "mostamari" ? 20000 : 0);
  const [partNo, setPartNo] = useState(family === "mostamari" ? 1 : 0);
  const [files, setFiles] = useState<File[]>([]);
  const [previewed, setPreviewed] = useState(false);
  const [livePending, setLivePending] = useState(0);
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
        if (cancelled) return;
        if (!res.ok || !data.ok) {
          setError(data.message || "خواندن برگشتی‌های ذخیره‌شده ناموفق بود");
          return;
        }
        const saved = Array.isArray(data.rows) ? data.rows : [];
        setSavedRows(saved);
        setRows(saved);
        setLivePending(Number(data.livePending || 0));
        setMessage(data.message || null);
      } catch {
        if (!cancelled) setError("خواندن برگشتی‌های ذخیره‌شده ناموفق بود");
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
  const summary = useMemo(() => {
    const matched = rows.filter((row) => row.matched);
    const unmatched = rows.filter((row) => !row.matched);
    const changed = matched.filter((row) => row.errorText.includes("فرق دارد"));
    const same = matched.filter((row) => row.errorText.includes("همان شبای دانلود"));
    const money = matched.reduce((sum, row) => sum + (Number(row.money) || 0), 0);
    const byProvince = new Map<string, { count: number; money: number }>();
    for (const row of matched) {
      const key = String(row.province || "").trim() || "بدون استان";
      const prev = byProvince.get(key) || { count: 0, money: 0 };
      prev.count += 1;
      prev.money += Number(row.money) || 0;
      byProvince.set(key, prev);
    }
    return {
      matched: matched.length,
      unmatched: unmatched.length,
      changed: changed.length,
      same: same.length,
      money,
      provinces: [...byProvince.entries()].sort((a, b) => b[1].count - a[1].count),
    };
  }, [rows]);
  const savedTotalPages = Math.max(1, Math.ceil(savedRows.length / PAGE_SIZE) || 1);
  const savedSafePage = Math.min(savedPage, savedTotalPages);
  const savedPageRows = useMemo(() => {
    const start = (savedSafePage - 1) * PAGE_SIZE;
    return savedRows.slice(start, start + PAGE_SIZE);
  }, [savedRows, savedSafePage]);
  const canPickFiles = Boolean(trId) && !locked && !busy;
  const canPreview = canPickFiles && files.length > 0;
  const hasPreviewErrors = previewed && rows.length > 0;
  const savedKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const row of savedRows) {
      keys.add(`${row.nid}|${row.sheba || row.account}|${row.errorText}|${row.money ?? ""}`);
    }
    return keys;
  }, [savedRows]);
  const unsavedPreview = previewed && rows.some(
    (row) =>
      !savedKeys.has(`${row.nid}|${row.sheba || row.account}|${row.errorText}|${row.money ?? ""}`),
  );

  async function excludeLiveReturns() {
    if (!trId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/wizard/moheb-return", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ family, trId, action: "exclude-live" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        throw new Error(data.message || "حذف برگشتی محب از جدول اصلی ناموفق بود");
      }
      setLivePending(Number(data.livePending || 0));
      setMessage(data.message || null);
      if (Array.isArray(data.rows)) setSavedRows(data.rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function upload(save: boolean) {
    if (!trId || busy) return;
    if (!files.length) {
      setError("ابتدا فایل‌های خطای محب را انتخاب کنید");
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(save ? "در حال ذخیره برگشتی‌ها…" : "در حال جدا کردن شماره شبا و تطبیق با لیست پرداخت…");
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
      if (save && trId) {
        const savedRes = await fetch(
          `/api/wizard/moheb-return?family=${family}&trId=${trId}`,
        );
        const savedData = await savedRes.json().catch(() => ({}));
        if (savedRes.ok && savedData.ok) {
          setSavedRows(Array.isArray(savedData.rows) ? savedData.rows : []);
          setSavedPage(1);
          const pending = Number(savedData.livePending || data.livePending || 0);
          setLivePending(pending);
          if (
            !deferLiveExclude &&
            pending > 0 &&
            window.confirm(
              `این تراکنش از قبل در جدول اصلی نوشته شده است.\n\n${pending.toLocaleString("fa-IR")} ردیف برگشتی محب هنوز در جدول اصلی است.\nآیا این برگشتی‌ها از ردیف‌های تاییدشده حذف شوند؟`,
            )
          ) {
            await excludeLiveReturns();
          }
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setMessage(null);
      setPreviewed(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel p-5 space-y-4">
      <h2 className="font-[family-name:var(--font-display)] text-2xl">سامانه محب</h2>
      <p className="text-sm text-[var(--ink-soft)] leading-7">
        چند فایل خطای محب را انتخاب کنید و «پیش نمایش عدم تطابق محب» را بزنید.
        فایل همان قالب سامانه محب است. شماره شبا از داخل متن فایل جدا می‌شود و ردیف‌ها
        با شماره شبا به لیست پرداخت همین تراکنش وصل می‌شوند. ردیف‌های تکراری حذف می‌شوند
        و نامنطبق‌ها نمایش داده می‌شوند. ذخیره فقط با «ذخیره به عنوان برگشتی» انجام می‌شود.
        {standalone
          ? ""
          : " اگر فایل پارت‌بندی شده باشد، پارت ۱ ردیف ۱ تا اندازه پارت است و پارت بعد از ردیف بعدی شروع می‌شود."}
      </p>
      {standalone || family === "yarane" ? null : (
        <>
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
        </>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {standalone ? null : (
        <button
          type="button"
          className="btn btn-ghost"
          disabled={locked || busy}
          onClick={onPrev}
        >
          قبلی
        </button>
        )}
        <label className={`btn btn-ghost text-sm ${canPickFiles ? "cursor-pointer" : "pointer-events-none opacity-60"}`}>
          انتخاب فایل‌های محب
          <input
            type="file"
            accept=".xlsx,.xls,.csv"
            multiple
            className="hidden"
            disabled={!canPickFiles}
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
          disabled={!canPreview}
          onClick={() => void upload(false)}
        >
          {busy ? <LoadingSpinner size="sm" inline /> : null}
          پیش نمایش عدم تطابق محب
        </button>
        <button
          type="button"
          className="btn btn-primary text-sm"
          disabled={locked || busy || !hasPreviewErrors}
          onClick={() => void upload(true)}
        >
          ذخیره به عنوان برگشتی
        </button>
        {downloadButton}
        {standalone ? null : (
        <button
          type="button"
          className="btn btn-ghost"
          disabled={locked || busy || unsavedPreview || confirmBlocked}
          title={
            unsavedPreview
              ? "ابتدا مغایرت‌های بارگذاری‌شده را ذخیره کنید"
              : undefined
          }
          onClick={onNext}
        >
          {confirmLabel}
        </button>
        )}
        {cancelButton ? <span className="btn-step-end inline-flex">{cancelButton}</span> : null}
      </div>
      {files.length ? (
        <div className="rounded-xl border border-[var(--line)] px-3 py-2">
          <p className="text-sm font-semibold">
            {files.length.toLocaleString("fa-IR")} فایل بارگذاری‌شده
          </p>
          <ul className="mt-1 space-y-1 text-sm text-[var(--ink-soft)]">
            {files.map((file) => (
              <li key={`${file.name}-${file.size}-${file.lastModified}`}>{file.name}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {busy ? (
        <p className="text-sm text-[var(--ink-soft)]">لطفاً صبر کنید — تطبیق فایل بزرگ ممکن است کمی طول بکشد.</p>
      ) : null}
      {error ? <p className="text-sm text-[var(--bad)]">{error}</p> : null}
      {message ? <p className="text-sm text-[var(--brand)]">{message}</p> : null}
      {rows.length ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-[var(--line)] p-3">
            <div className="text-xs text-[var(--ink-soft)]">وصل‌شده</div>
            <div className="font-semibold mt-1">{faNum(summary.matched)}</div>
          </div>
          <div className="rounded-xl border border-[var(--line)] p-3">
            <div className="text-xs text-[var(--ink-soft)]">وصل‌نشده</div>
            <div className="font-semibold mt-1">{faNum(summary.unmatched)}</div>
          </div>
          <div className="rounded-xl border border-[var(--line)] p-3">
            <div className="text-xs text-[var(--ink-soft)]">شبا عوض شده / همان شبا</div>
            <div className="font-semibold mt-1">
              {faNum(summary.changed)} / {faNum(summary.same)}
            </div>
          </div>
          <div className="rounded-xl border border-[var(--line)] p-3">
            <div className="text-xs text-[var(--ink-soft)]">جمع مبلغ وصل‌شده</div>
            <div className="font-semibold mt-1">{faNum(summary.money)}</div>
          </div>
          {family === "yarane" && summary.provinces.length ? (
            <div className="rounded-xl border border-[var(--line)] p-3 sm:col-span-2 lg:col-span-4">
              <div className="text-xs text-[var(--ink-soft)] mb-2">جمع استان</div>
              <div className="flex flex-wrap gap-2 text-xs">
                {summary.provinces.map(([name, item]) => (
                  <span key={name} className="rounded-lg border border-[var(--line)] px-2 py-1">
                    {name}: {faNum(item.count)} مرکز · {faNum(item.money)}
                  </span>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
      {livePending > 0 ? (
        <div className="rounded-xl border border-[var(--line)] px-3 py-2 flex flex-wrap items-center gap-2">
          <p className="text-sm text-[var(--ink-soft)]">
            {livePending.toLocaleString("fa-IR")} ردیف برگشتی محب هنوز در جدول اصلی این تراکنش تاییدشده است.
          </p>
          <button
            type="button"
            className="btn btn-primary text-sm"
            disabled={busy || !trId}
            onClick={() => {
              if (
                window.confirm(
                  `آیا ${livePending.toLocaleString("fa-IR")} ردیف برگشتی محب از جدول اصلی حذف شود؟`,
                )
              ) {
                void excludeLiveReturns();
              }
            }}
          >
            حذف برگشتی‌ها از جدول اصلی
          </button>
        </div>
      ) : null}

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">
            برگشتی‌های ذخیره‌شده این تراکنش
            {trId ? ` #${trId.toLocaleString("fa-IR")}` : ""}
          </h3>
          {trId && !standalone ? (
            <Link
              href={`/reports/moheb-returns?trId=${trId}`}
              className="btn btn-ghost text-xs"
            >
              پیگیری در گزارش برگشتی محب
            </Link>
          ) : null}
        </div>
        <div className="requests-table moheb-grid w-full border border-[var(--line)] rounded-xl overflow-x-auto">
          <table className="data text-xs">
            <thead>
              <tr>
                <th>ردیف</th>
                <th>نام</th>
                <th>نام خانوادگی</th>
                <th>کد ملی</th>
                <th>شبا / حساب</th>
                {family === "yarane" ? <th>استان</th> : null}
                {family === "yarane" ? <th>تماس</th> : null}
                {family === "yarane" ? <th>مرحله قبل</th> : null}
                <th>مبلغ</th>
                <th className="moheb-error">شرح خطا</th>
                <th>برچسب</th>
                <th>وضعیت رفع</th>
              </tr>
            </thead>
            <tbody>
              {savedPageRows.map((r) => (
                <tr key={`saved-${r.rowNo}-${r.nid}-${r.sheba}`}>
                  <td>{faNum(r.rowNo)}</td>
                  <td>{r.firstName || "—"}</td>
                  <td>{r.lastName || "—"}</td>
                  <td dir="ltr">{r.nid || "—"}</td>
                  <td dir="ltr">{r.sheba || r.account || "—"}</td>
                  {family === "yarane" ? <td>{r.province || "—"}</td> : null}
                  {family === "yarane" ? <td>{contactText(r)}</td> : null}
                  {family === "yarane" ? <td>{r.reviewStep || "—"}</td> : null}
                  <td dir="ltr">{r.money == null ? "—" : faNum(r.money)}</td>
                  <td className="moheb-error">{r.errorText || "—"}</td>
                  <td>{r.label || "—"}</td>
                  <td>{r.resolveStatus === "resolved" ? "رفع شده" : "باز"}</td>
                </tr>
              ))}
              {!savedPageRows.length ? (
                <tr>
                  <td colSpan={family === "yarane" ? 12 : 9}>برگشتی ذخیره‌شده‌ای برای این تراکنش نیست</td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        {savedRows.length ? (
          <TablePager
            page={savedSafePage}
            totalPages={savedTotalPages}
            total={savedRows.length}
            onPageChange={setSavedPage}
          />
        ) : null}
      </div>

      <div className="requests-table moheb-grid w-full border border-[var(--line)] rounded-xl overflow-x-auto">
        <table className="data text-xs">
          <thead>
            <tr>
              <th>ردیف</th>
              <th>شماره سطر</th>
              <th>نام</th>
              <th>نام خانوادگی</th>
              <th>کد ملی</th>
              <th>شبا / حساب</th>
                <th>محل / مرکز</th>
              {family === "yarane" ? <th>استان</th> : null}
              {family === "yarane" ? <th>تماس</th> : null}
              {family === "yarane" ? <th>مرحله قبل</th> : null}
              <th>مبلغ</th>
              <th className="moheb-error">شرح خطا</th>
              <th>برگشتی محب</th>
            </tr>
          </thead>
          <tbody>
            {pageRows.map((r) => (
              <tr key={`${r.rowNo}-${r.nid}-${r.sheba}`}>
                <td>{faNum(r.rowNo)}</td>
                <td>{r.disketteRow ? faNum(r.disketteRow) : "—"}</td>
                <td>{r.firstName || "—"}</td>
                <td>{r.lastName || "—"}</td>
                <td dir="ltr">{r.nid || "—"}</td>
                <td dir="ltr">{r.sheba || r.account || "—"}</td>
                <td>{r.supplyOrCenter || "—"}</td>
                {family === "yarane" ? <td>{r.province || "—"}</td> : null}
                {family === "yarane" ? <td>{contactText(r)}</td> : null}
                {family === "yarane" ? <td>{r.reviewStep || "—"}</td> : null}
                <td dir="ltr">
                  {r.money == null ? "—" : faNum(r.money)}
                </td>
                <td className="moheb-error">{r.errorText || "—"}</td>
                <td>{r.label || "—"}</td>
              </tr>
            ))}
            {!pageRows.length ? (
              <tr>
                <td colSpan={family === "yarane" ? 13 : 10}>پس از بارگذاری فایل خطا، ردیف‌ها اینجا نمایش داده می‌شوند</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      {rows.length ? (
        <TablePager
          page={safePage}
          totalPages={totalPages}
          total={rows.length}
          onPageChange={setPage}
        />
      ) : null}
    </div>
  );
}
