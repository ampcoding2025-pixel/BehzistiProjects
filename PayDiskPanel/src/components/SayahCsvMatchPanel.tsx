"use client";

import { useCallback, useEffect, useState } from "react";
import { FaDataTable } from "@/components/FaDataTable";
import { LoadingSpinner } from "@/components/LoadingSpinner";

type ParseInfo = {
  headers: string[];
  nidColumn: string | null;
  shebaColumn: string | null;
  totalDataLines: number;
  validRows: number;
  issues: Array<{ line: number; message: string; raw?: string }>;
};

type MismatchRow = {
  line: number | null;
  nationalId: string;
  shebaId: string;
  message: string;
  matched?: boolean | null;
  transport?: string | null;
};

export function SayahCsvMatchPanel() {
  const [fileName, setFileName] = useState<string | null>(null);
  const [csvText, setCsvText] = useState("");
  const [ownerType, setOwnerType] = useState("1");
  const [limit, setLimit] = useState(100);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [parse, setParse] = useState<ParseInfo | null>(null);
  const [preview, setPreview] = useState<
    Array<{
      line: number;
      nationalId: string;
      shebaId: string;
      accountOwnerType: string;
    }>
  >([]);
  const [mismatches, setMismatches] = useState<MismatchRow[]>([]);
  const [errors, setErrors] = useState<MismatchRow[]>([]);
  const [stats, setStats] = useState<{
    checked: number;
    matchCount: number;
    mismatchCount: number;
    errorCount: number;
  } | null>(null);
  const [svc, setSvc] = useState<{
    configured: boolean;
    mode: string;
    restReady: boolean;
    soapReady: boolean;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/sayah/csv-match");
        const data = await res.json();
        if (cancelled || !data?.ok) return;
        setSvc({
          configured: !!data.configured,
          mode: String(data.mode || "auto"),
          restReady: !!data.restReady,
          soapReady: !!data.soapReady,
        });
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const onFile = useCallback(async (file: File | null) => {
    setError(null);
    setMessage(null);
    setParse(null);
    setPreview([]);
    setMismatches([]);
    setErrors([]);
    setStats(null);
    if (!file) {
      setFileName(null);
      setCsvText("");
      return;
    }
    setFileName(file.name);
    const text = await file.text();
    setCsvText(text);
  }, []);

  async function dryRun() {
    if (!csvText.trim()) {
      setError("ابتدا فایل CSV را انتخاب کنید");
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/sayah/csv-match", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          csvText,
          accountOwnerType: ownerType,
          limit,
          dryRun: true,
        }),
      });
      const data = await res.json();
      setParse(data.parse || null);
      setPreview(Array.isArray(data.preview) ? data.preview : []);
      if (!res.ok || !data.ok) {
        setError(data.message || "خواندن فایل ناموفق");
        return;
      }
      setMessage(
        `${Number(data.parse?.validRows || 0).toLocaleString("fa-IR")} ردیف آماده تطبیق`,
      );
    } catch {
      setError("خطای شبکه");
    } finally {
      setBusy(false);
    }
  }

  async function runMatch() {
    if (!csvText.trim()) {
      setError("ابتدا فایل CSV را انتخاب کنید");
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    setMismatches([]);
    setErrors([]);
    setStats(null);
    const ac = new AbortController();
    const timer = window.setTimeout(() => ac.abort(), 180_000);
    try {
      const res = await fetch("/api/sayah/csv-match", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: ac.signal,
        body: JSON.stringify({
          csvText,
          accountOwnerType: ownerType,
          limit,
          delayMs: 40,
          concurrency: 4,
        }),
      });
      const data = await res.json();
      setParse(data.parse || null);
      if (!res.ok || !data.ok) {
        setError(data.message || "تطبیق سیاح ناموفق");
        return;
      }
      setStats({
        checked: Number(data.checked || 0),
        matchCount: Number(data.matchCount || 0),
        mismatchCount: Number(data.mismatchCount || 0),
        errorCount: Number(data.errorCount || 0),
      });
      setMismatches(
        (data.mismatches || []).map((r: MismatchRow) => ({
          ...r,
          _rowKey: `m-${r.line}-${r.nationalId}-${r.shebaId}`,
        })),
      );
      setErrors(
        (data.errors || []).map((r: MismatchRow) => ({
          ...r,
          _rowKey: `e-${r.line}-${r.nationalId}-${r.shebaId}`,
        })),
      );
      setMessage(data.message || null);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setError("زمان انتظار تمام شد — تعداد ردیف را کم کنید");
      } else {
        setError("خطای شبکه");
      }
    } finally {
      window.clearTimeout(timer);
      setBusy(false);
    }
  }

  function downloadMismatches() {
    if (!mismatches.length) return;
    const lines = [
      "line,nationalId,shebaId,message",
      ...mismatches.map(
        (r) =>
          `${r.line ?? ""},${r.nationalId},${r.shebaId},"${String(r.message || "").replace(/"/g, '""')}"`,
      ),
    ];
    const blob = new Blob(["\uFEFF" + lines.join("\n")], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sayah-mismatches-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4 max-w-5xl">
      <div className="panel p-5 space-y-4">
        <div>
          <h1 className="font-[family-name:var(--font-display)] text-2xl">
            تطبیق سیاح از CSV
          </h1>
          <p className="text-sm text-[var(--ink-soft)] leading-7 mt-1">
            فایل CSV با ستون‌های کد ملی و شبا را بارگذاری کنید؛ سرویس سیاح بانک
            مرکزی فقط ردیف‌های مغایر (عدم تطبیق شبا↔کد ملی) را گزارش می‌کند.
          </p>
        </div>

        {svc ? (
          <div className="text-xs text-[var(--ink-soft)] leading-6">
            سیاح: {svc.configured ? "پیکربندی‌شده" : "پیکربندی نشده"} · حالت{" "}
            <span dir="ltr">{svc.mode}</span>
            {svc.restReady ? " · REST" : ""}
            {svc.soapReady ? " · SOAP" : ""}
          </div>
        ) : null}

        <div className="flex flex-wrap gap-3 items-end">
          <div className="field min-w-[14rem] flex-1">
            <label htmlFor="sayah-csv-file">فایل CSV</label>
            <input
              id="sayah-csv-file"
              type="file"
              accept=".csv,.txt,text/csv,text/plain"
              disabled={busy}
              onChange={(e) => void onFile(e.target.files?.[0] || null)}
            />
            {fileName ? (
              <div className="text-[11px] text-[var(--ink-soft)] mt-1" dir="ltr">
                {fileName}
              </div>
            ) : null}
          </div>
          <div className="field min-w-[8rem]">
            <label htmlFor="sayah-owner">نوع مالک (پیش‌فرض)</label>
            <select
              id="sayah-owner"
              value={ownerType}
              disabled={busy}
              onChange={(e) => setOwnerType(e.target.value)}
            >
              <option value="1">حقیقی ایرانی</option>
              <option value="2">حقوقی ایرانی</option>
              <option value="3">حقیقی خارجی</option>
              <option value="4">حقوقی خارجی</option>
            </select>
          </div>
          <div className="field min-w-[7rem]">
            <label htmlFor="sayah-limit">حداکثر ردیف</label>
            <input
              id="sayah-limit"
              type="number"
              min={1}
              max={300}
              value={limit}
              disabled={busy}
              onChange={(e) => setLimit(Number(e.target.value) || 100)}
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="btn btn-ghost"
            disabled={busy || !csvText}
            onClick={() => void dryRun()}
          >
            پیش‌نمایش ستون‌ها
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || !csvText || svc?.configured === false}
            onClick={() => void runMatch()}
          >
            {busy ? <LoadingSpinner size="sm" inline /> : null}
            اجرای تطبیق سیاح
          </button>
          {mismatches.length > 0 ? (
            <button
              type="button"
              className="btn btn-ghost"
              disabled={busy}
              onClick={downloadMismatches}
            >
              دانلود مغایرت‌ها
            </button>
          ) : null}
        </div>

        {error ? (
          <div className="rounded-xl bg-[#fde6e9] text-[var(--bad)] px-3 py-2 text-xs">
            {error}
          </div>
        ) : null}
        {message ? (
          <p className="text-sm text-[var(--ink-soft)]">{message}</p>
        ) : null}

        {parse ? (
          <div className="text-xs text-[var(--ink-soft)] leading-6 space-y-1">
            <div>
              ستون کد ملی:{" "}
              <span dir="ltr">{parse.nidColumn || "—"}</span> · ستون شبا:{" "}
              <span dir="ltr">{parse.shebaColumn || "—"}</span> · سطر داده:{" "}
              {parse.totalDataLines.toLocaleString("fa-IR")} · معتبر:{" "}
              {parse.validRows.toLocaleString("fa-IR")}
            </div>
            {parse.issues.length > 0 ? (
              <div className="text-[var(--warn)]">
                {parse.issues.slice(0, 5).map((iss, i) => (
                  <div key={i}>
                    سطر {iss.line}: {iss.message}
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {stats ? (
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="rounded-lg bg-[var(--paper-2)] px-3 py-1.5">
              بررسی‌شده: {stats.checked.toLocaleString("fa-IR")}
            </span>
            <span className="rounded-lg bg-[#e7f6ee] text-[var(--ok)] px-3 py-1.5">
              تطبیق: {stats.matchCount.toLocaleString("fa-IR")}
            </span>
            <span className="rounded-lg bg-[#fff1db] text-[var(--warn)] px-3 py-1.5">
              مغایرت: {stats.mismatchCount.toLocaleString("fa-IR")}
            </span>
            <span className="rounded-lg bg-[#fde6e9] text-[var(--bad)] px-3 py-1.5">
              خطا: {stats.errorCount.toLocaleString("fa-IR")}
            </span>
          </div>
        ) : null}
      </div>

      {preview.length > 0 && !stats ? (
        <div className="panel p-4 space-y-2">
          <div className="text-sm font-semibold">پیش‌نمایش ردیف‌ها</div>
          <FaDataTable
            columns={["line", "nationalId", "shebaId", "accountOwnerType"]}
            columnTitles={{
              line: "سطر",
              nationalId: "کد ملی",
              shebaId: "شبا",
              accountOwnerType: "نوع",
            }}
            rows={preview}
            empty="—"
          />
        </div>
      ) : null}

      {mismatches.length > 0 ? (
        <div className="panel p-4 space-y-2">
          <div className="text-sm font-semibold text-[var(--warn)]">
            مغایرت‌های سیاح
          </div>
          <FaDataTable
            columns={["line", "nationalId", "shebaId", "message"]}
            columnTitles={{
              line: "سطر",
              nationalId: "کد ملی",
              shebaId: "شبا",
              message: "پیام",
            }}
            rows={mismatches}
            empty="مغایرتی نیست"
            rowKey={(r) => String((r as { _rowKey?: string })._rowKey || r.shebaId)}
          />
        </div>
      ) : null}

      {errors.length > 0 ? (
        <div className="panel p-4 space-y-2">
          <div className="text-sm font-semibold text-[var(--bad)]">
            خطاهای سرویس
          </div>
          <FaDataTable
            columns={["line", "nationalId", "shebaId", "message"]}
            columnTitles={{
              line: "سطر",
              nationalId: "کد ملی",
              shebaId: "شبا",
              message: "پیام",
            }}
            rows={errors}
            empty="—"
            rowKey={(r) => String((r as { _rowKey?: string })._rowKey || r.shebaId)}
          />
        </div>
      ) : null}
    </div>
  );
}
