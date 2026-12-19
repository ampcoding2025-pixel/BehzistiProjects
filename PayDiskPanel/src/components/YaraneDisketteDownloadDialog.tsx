"use client";

import { useState } from "react";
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
  const [format, setFormat] = useState<YaraneExportFormat>("csv-excel");
  const [busy, setBusy] = useState(false);

  if (!open || !trId) return null;

  async function startDownload(ibnScope: YaraneExportIbnScope) {
    if (!canDownload || !trId || busy) return;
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
    const url = `/api/wizard/yarane/export?trId=${trId}&format=${encodeURIComponent(format)}&ibn=${encodeURIComponent(ibnScope)}`;
    try {
      await downloadUrlAsFile(url, `yarane-diskette-${trId}.${ext}`);
      onClose();
      onMessage?.(
        `دانلود دیسکت یارانه «${fmtLabel}» تمام شد — yarane-diskette-${trId}.${ext}`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      onError?.(msg);
      onMessage?.(null);
    } finally {
      setBusy(false);
    }
  }

  return (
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
          <fieldset className="space-y-2">
            <legend className="font-semibold text-sm mb-1">قالب فایل</legend>
            {YARANE_EXPORT_FORMATS.map((f) => (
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
                  onChange={() => setFormat(f.id)}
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
              فایل با پسوند درست (.csv / .tsv / .xlsx) ذخیره می‌شود — نه به‌صورت PDF.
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
                onClick={() => void startDownload(scope.id)}
              >
                {busy ? "در حال دانلود…" : scope.labelFa}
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
  );
}
