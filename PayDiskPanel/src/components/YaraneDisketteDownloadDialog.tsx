"use client";

import { useEffect, useState } from "react";
import { DiskettePartitionDialog } from "@/components/DiskettePartitionDialog";
import { downloadUrlAsFile } from "@/lib/browser-download";
import {
  YARANE_EXPORT_FORMATS,
  YARANE_EXPORT_IBN_SCOPES,
  type YaraneExportFormat,
  type YaraneExportIbnScope,
} from "@/lib/yarane/export-formats";

type Props = {
  open: boolean;
  trId: number;
  payedRowsHint?: number;
  canDownload: boolean;
  onClose: () => void;
  onMessage?: (message: string | null) => void;
  onError?: (message: string | null) => void;
};

/** Same diskette prompt as the یارانه wizard step. */
export function YaraneDisketteDownloadDialog(props: Props) {
  const { open, trId, payedRowsHint = 0, canDownload, onClose, onMessage, onError } =
    props;
  const [format, setFormat] = useState<YaraneExportFormat>("moheb-xlsx");
  const [busy, setBusy] = useState(false);
  const [partSize, setPartSize] = useState(19500);
  const [partitionOpen, setPartitionOpen] = useState(false);
  const [pendingIbn, setPendingIbn] = useState<YaraneExportIbnScope | null>(null);
  const [rows, setRows] = useState(payedRowsHint);
  const [localError, setLocalError] = useState<string | null>(null);
  const [nightCareAvailable, setNightCareAvailable] = useState(false);

  useEffect(() => {
    if (!open) return;
    setPartitionOpen(false);
    setPendingIbn(null);
    setBusy(false);
    setLocalError(null);
    setRows(payedRowsHint);
    setFormat("moheb-xlsx");
    setNightCareAvailable(false);

    if (!trId || !canDownload) return;
    let active = true;
    void fetch(
      `/api/wizard/yarane/export?trId=${trId}&format=night-care-report&available=1`,
    )
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          throw new Error(data.message || "بررسی قالب شبانه‌روزی انجام نشد");
        }
        if (active) setNightCareAvailable(data.available === true);
      })
      .catch((err) => {
        if (!active) return;
        const msg = err instanceof Error ? err.message : String(err);
        setLocalError(msg);
      });
    return () => {
      active = false;
    };
  }, [open, trId, payedRowsHint, canDownload]);

  if (!open || !trId) return null;

  async function refreshEstimate(ibnScope: YaraneExportIbnScope) {
    try {
      const res = await fetch(
        `/api/wizard/yarane/export?trId=${trId}&format=${encodeURIComponent(format)}&ibn=${encodeURIComponent(ibnScope)}&estimate=1`,
      );
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) setRows(Number(data.rows || 0));
    } catch {
      /* keep hint */
    }
  }

  function requestDownload(ibnScope: YaraneExportIbnScope) {
    if (!canDownload || !trId || busy) return;
    setPendingIbn(ibnScope);
    setPartitionOpen(true);
    setLocalError(null);
    void refreshEstimate(ibnScope);
  }

  async function startDownload(ibnScope: YaraneExportIbnScope, size: number) {
    if (!canDownload || !trId || busy) return;
    if (size <= 0) {
      const msg = "برای دانلود باید اندازه پارتیشن را وارد کنید";
      setLocalError(msg);
      onError?.(msg);
      return;
    }
    const scopeLabel =
      YARANE_EXPORT_IBN_SCOPES.find((s) => s.id === ibnScope)?.labelFa ||
      ibnScope;
    const fmtLabel =
      YARANE_EXPORT_FORMATS.find((f) => f.id === format)?.labelFa || format;
    const ext =
      YARANE_EXPORT_FORMATS.find((f) => f.id === format)?.ext || "csv";
    onError?.(null);
    setBusy(true);
    onMessage?.(
      `دانلود دیسکت یارانه «${fmtLabel}» (${scopeLabel}) شروع شد…`,
    );
    const totalRows =
      format === "night-care-report"
        ? Math.max(0, rows)
        : Math.max(0, rows || payedRowsHint || 0);
    const split = !totalRows || totalRows > size;
    const parts = split
      ? Math.max(1, Math.ceil(Math.max(totalRows, 1) / size))
      : 1;
    const base = `/api/wizard/yarane/export?trId=${trId}&format=${encodeURIComponent(format)}&ibn=${encodeURIComponent(ibnScope)}`;
    const url = split
      ? `${base}&bundle=zip&partSize=${size}${totalRows > 0 ? `&parts=${parts}` : ""}`
      : `${base}&partSize=${size}&part=1&parts=1`;
    const fallback = split
      ? `yarane-${format}-${trId}-parts.zip`
      : format === "night-care-report"
        ? `yarane-night-care-${trId}.${ext}`
        : format === "kalabarg"
          ? `yarane-kalabarg-${trId}.${ext}`
        : `yarane-diskette-${trId}.${ext}`;
    try {
      await downloadUrlAsFile(url, fallback);
      setPartitionOpen(false);
      setPendingIbn(null);
      onClose();
      onMessage?.(
        `دانلود دیسکت یارانه «${fmtLabel}» تمام شد — ${fallback}`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setLocalError(msg);
      onError?.(msg);
      onMessage?.(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {!partitionOpen ? (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="yarane-list-export-title"
          onClick={onClose}
        >
          <div
            className="w-full max-w-lg max-h-[85vh] overflow-hidden rounded-2xl bg-white shadow-xl border border-[var(--line)] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-[var(--line)] flex items-start justify-between gap-3">
              <div>
                <h2
                  id="yarane-list-export-title"
                  className="font-semibold text-lg"
                >
                  دانلود دیسکت یارانه
                </h2>
                <p className="text-xs text-[var(--ink-soft)] mt-1">
                  تراکنش #{trId}
                  {payedRowsHint > 0
                    ? ` · حدود ${payedRowsHint.toLocaleString("fa-IR")} ردیف`
                    : ""}
                </p>
              </div>
              <button type="button" className="btn btn-ghost text-xs" onClick={onClose}>
                بستن
              </button>
            </div>

            <div className="p-4 overflow-y-auto min-h-0 flex-1 space-y-4 text-sm">
              {localError ? (
                <p className="text-sm text-red-700" role="alert">
                  {localError}
                </p>
              ) : null}
              <fieldset className="space-y-2">
                <legend className="font-semibold text-sm mb-1">قالب فایل</legend>
                {YARANE_EXPORT_FORMATS.filter(
                  (f) =>
                    f.id !== "night-care-report" || nightCareAvailable,
                ).map((f) => (
                  <label
                    key={f.id}
                    className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 cursor-pointer ${
                      format === f.id
                        ? "border-[var(--accent)] bg-[var(--paper)]"
                        : "border-[var(--line)]"
                    }`}
                  >
                    <input
                      type="radio"
                      name={`yarane-list-export-format-${trId}`}
                      className="mt-1"
                      checked={format === f.id}
                      onChange={() => {
                        setFormat(f.id);
                        setRows(
                          f.id === "night-care-report" ? 0 : payedRowsHint,
                        );
                      }}
                    />
                    <span className="min-w-0">
                      <span className="font-medium">{f.labelFa}</span>
                      <span className="block text-xs text-[var(--ink-soft)] leading-5 mt-0.5">
                        {f.hintFa}
                      </span>
                    </span>
                  </label>
                ))}
              </fieldset>

              <div className="space-y-2">
                <p className="font-semibold text-sm">دانلود بر اساس شبا (مرکز)</p>
                <p className="text-xs text-[var(--ink-soft)] leading-5">
                  پس از انتخاب محدوده، اندازه پارتیشن را وارد کنید. فایل با پسوند
                  درست ذخیره می‌شود.
                </p>
              </div>
            </div>

            <div className="px-4 py-3 border-t border-[var(--line)] flex flex-col gap-2">
              <div className="flex flex-wrap gap-2">
                {YARANE_EXPORT_IBN_SCOPES.map((scope) => (
                  <button
                    key={scope.id}
                    type="button"
                    className="btn btn-primary text-xs inline-flex items-center gap-1.5 flex-1 min-w-[8rem] justify-center"
                    disabled={!canDownload || busy}
                    title={scope.hintFa}
                    onClick={() => requestDownload(scope.id)}
                  >
                    {scope.labelFa}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="btn btn-ghost text-xs self-end"
                disabled={busy}
                onClick={onClose}
              >
                انصراف
              </button>
            </div>
          </div>
        </div>
      ) : null}
      <DiskettePartitionDialog
        open={partitionOpen && !!pendingIbn}
        titleId="yarane-list-partition-title"
        subtitle={
          YARANE_EXPORT_IBN_SCOPES.find((s) => s.id === pendingIbn)?.labelFa
        }
        rows={
          format === "night-care-report" ? rows : rows || payedRowsHint
        }
        partSize={partSize}
        busy={busy}
        error={localError}
        onPartSize={setPartSize}
        onBack={() => {
          setPartitionOpen(false);
          setPendingIbn(null);
        }}
        onConfirm={() => {
          if (pendingIbn) void startDownload(pendingIbn, partSize);
        }}
      />
    </>
  );
}
