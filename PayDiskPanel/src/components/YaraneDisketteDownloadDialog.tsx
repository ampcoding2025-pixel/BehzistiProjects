"use client";

import { useEffect, useMemo, useState } from "react";
import { DiskettePartitionDialog } from "@/components/DiskettePartitionDialog";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { downloadUrlAsFile } from "@/lib/browser-download";
import { suggestMostamariExport } from "@/lib/mostamari/export-formats";
import {
  YARANE_EXPORT_FORMATS,
  type YaraneExportFormat,
} from "@/lib/yarane/export-formats";

type Props = {
  open: boolean;
  trId: number;
  payedRowsHint?: number;
  canDownload: boolean;
  /** Draft diskette, same window as «دانلود پیش‌نویس». */
  fromDraft?: boolean;
  nightCareAvailable?: boolean;
  onClose: () => void;
  onBusy?: (busy: boolean) => void;
  onMessage?: (message: string | null) => void;
  onError?: (message: string | null) => void;
};

function isMohebFormat(format: YaraneExportFormat) {
  return format === "moheb-xlsx" || format === "moheb-csv";
}

/** Same diskette window as the یارانه «ارسال نامه» step. */
export function YaraneDisketteDownloadDialog(props: Props) {
  const {
    open,
    trId,
    payedRowsHint = 0,
    canDownload,
    fromDraft = false,
    nightCareAvailable,
    onClose,
    onBusy,
    onMessage,
    onError,
  } = props;
  const [format, setFormat] = useState<YaraneExportFormat>("moheb-xlsx");
  const [busy, setBusy] = useState(false);
  const [partSize, setPartSize] = useState(19500);
  const [mohebPartSize, setMohebPartSize] = useState(19500);
  const [partitionOpen, setPartitionOpen] = useState(false);
  const [rows, setRows] = useState(payedRowsHint);
  const [localError, setLocalError] = useState<string | null>(null);
  const [nightCare, setNightCare] = useState(!!nightCareAvailable);

  const advice = useMemo(() => suggestMostamariExport(rows || payedRowsHint), [rows, payedRowsHint]);

  useEffect(() => {
    onBusy?.(busy);
  }, [busy, onBusy]);

  useEffect(() => {
    if (!open) return;
    setPartitionOpen(false);
    setBusy(false);
    setLocalError(null);
    setRows(payedRowsHint);
    setFormat("moheb-xlsx");
    setNightCare(!!nightCareAvailable);
    let active = true;
    void fetch("/api/settings/moheb-part-size")
      .then((res) => res.json().catch(() => ({})))
      .then((data) => {
        const size = Math.floor(Number(data?.partSize) || 0);
        if (active && size > 0) {
          setMohebPartSize(size);
          setPartSize(size);
        }
      })
      .catch(() => {
        /* keep default */
      });
    if (trId) {
      void fetch(
        `/api/wizard/yarane/export?trId=${trId}&format=moheb-xlsx&ibn=all&nation=all&estimate=1`,
      )
        .then((res) => res.json().catch(() => ({})))
        .then((data) => {
          if (active && data?.ok) setRows(Number(data.rows || 0));
        })
        .catch(() => {
          /* keep hint */
        });
    }
    if (trId && nightCareAvailable == null) {
      void fetch(
        `/api/wizard/yarane/export?trId=${trId}&format=night-care-report&available=1`,
      )
        .then(async (res) => {
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.ok) return;
          if (active) setNightCare(data.available === true);
        })
        .catch(() => {
          /* hide night-care if the check fails */
        });
    }
    return () => {
      active = false;
    };
  }, [open, trId, payedRowsHint, nightCareAvailable]);

  if (!open || !trId) return null;

  function requestDownload() {
    if (!canDownload || !trId || busy) return;
    setLocalError(null);
    setPartitionOpen(true);
    const estimateFormat = format;
    void fetch(
      `/api/wizard/yarane/export?trId=${trId}&format=${encodeURIComponent(estimateFormat)}&ibn=all&nation=all&estimate=1`,
    )
      .then((res) => res.json().catch(() => ({})))
      .then((data) => {
        if (data?.ok) setRows(Number(data.rows || 0));
      })
      .catch(() => {
        /* keep hint */
      });
  }

  async function startDownload(size: number) {
    if (!canDownload || !trId || busy) return;
    const lockedSize = isMohebFormat(format) ? mohebPartSize : size;
    if (lockedSize <= 0) {
      const msg = "برای دانلود باید اندازه پارتیشن را وارد کنید";
      setLocalError(msg);
      onError?.(msg);
      return;
    }
    if (fromDraft && format === "financial-doc") {
      const msg = "سند مالی فقط پس از تایید از جدول live";
      setLocalError(msg);
      onError?.(msg);
      return;
    }
    const fmtLabel =
      YARANE_EXPORT_FORMATS.find((f) => f.id === format)?.labelFa || format;
    const ext = YARANE_EXPORT_FORMATS.find((f) => f.id === format)?.ext || "csv";
    const isBudget = format === "budget-form";
    const isNightCare = format === "night-care-report";
    onError?.(null);
    setBusy(true);
    onMessage?.(
      fromDraft
        ? `دانلود پیش‌نویس «${fmtLabel}» شروع شد…`
        : `دانلود دیسکت یارانه «${fmtLabel}» شروع شد…`,
    );
    const totalRows = Math.max(0, rows || payedRowsHint || 0);
    const split = !totalRows || totalRows > lockedSize;
    const parts = split
      ? Math.max(1, Math.ceil(Math.max(totalRows, 1) / lockedSize))
      : 1;
    const base = `/api/wizard/yarane/export?trId=${trId}&format=${encodeURIComponent(format)}&ibn=all&nation=all`;
    const url = split
      ? `${base}&bundle=zip&partSize=${lockedSize}${totalRows > 0 ? `&parts=${parts}` : ""}`
      : `${base}&partSize=${lockedSize}&part=1&parts=1`;
    const fallback = split
      ? `yarane-${format}-${trId}-parts.zip`
      : isNightCare
        ? `yarane-night-care-${trId}.${ext}`
        : isBudget
          ? `yarane-budget-form-${trId}.${ext}`
          : format === "kalabarg"
            ? `yarane-kalabarg-${trId}.${ext}`
            : fromDraft
              ? `yarane-draft-${trId}.${ext}`
              : `yarane-diskette-${trId}.${ext}`;
    try {
      await downloadUrlAsFile(url, fallback);
      setPartitionOpen(false);
      onClose();
      onMessage?.(
        fromDraft
          ? `دانلود پیش‌نویس تمام شد — ${fallback}`
          : `دانلود دیسکت یارانه «${fmtLabel}» تمام شد — ${fallback}`,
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

  const formats = YARANE_EXPORT_FORMATS.filter(
    (item) =>
      !(fromDraft && item.id === "financial-doc") &&
      (item.id !== "night-care-report" || nightCare),
  );
  const activePartSize = isMohebFormat(format) ? mohebPartSize : partSize;

  return (
    <>
      {!partitionOpen ? (
        <div
          className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="yarane-export-title"
          onClick={() => !busy && onClose()}
        >
          <div
            className="panel w-full max-w-lg max-h-[85vh] overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 shrink-0 px-5 pt-5 pb-3">
              <div>
                <h3
                  id="yarane-export-title"
                  className="font-[family-name:var(--font-display)] text-xl"
                >
                  {fromDraft ? "دانلود پیش‌نویس یارانه" : "دانلود یارانه"}
                </h3>
                <p className="text-xs text-[var(--ink-soft)] mt-1">
                  تراکنش #{trId}
                  {fromDraft ? " · از جدول پیش‌نویس" : ""}
                  {rows > 0
                    ? ` · حدود ${rows.toLocaleString("fa-IR")} ردیف`
                    : payedRowsHint > 0
                      ? ` · حدود ${payedRowsHint.toLocaleString("fa-IR")} ردیف`
                      : ""}
                </p>
              </div>
              <button
                type="button"
                className="btn btn-ghost text-sm"
                disabled={busy}
                onClick={onClose}
              >
                بستن
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5 space-y-4">
              {localError ? (
                <p className="text-sm text-[var(--bad)]" role="alert">
                  {localError}
                </p>
              ) : null}
              <div className="rounded-xl border border-[var(--line)] bg-[var(--paper)] p-3 text-xs space-y-1.5">
                <p className="leading-6">
                  {fromDraft
                    ? "در حالت پیش‌نویس، قالب محب برای ارسال به سامانه محب انتخاب شده است."
                    : advice.reasonFa}
                </p>
                <p className="text-[var(--ink-soft)]">
                  پیشنهاد:{" "}
                  <strong>
                    {fromDraft
                      ? "فرمت محب"
                      : YARANE_EXPORT_FORMATS.find((item) => item.id === advice.format)
                          ?.labelFa || advice.format}
                  </strong>
                  {" · "}
                  زمان تقریبی: {advice.etaFa}
                </p>
                <p className="text-[var(--ink-soft)] leading-5">{advice.waitTipFa}</p>
                <button
                  type="button"
                  className="btn btn-ghost text-xs"
                  onClick={() => setFormat(fromDraft ? "moheb-xlsx" : advice.format)}
                >
                  اعمال پیشنهاد قالب
                </button>
              </div>

              <label className="block space-y-1 text-sm">
                <span className="font-semibold">قالب فایل</span>
                <select
                  className="w-full rounded-lg border border-[var(--line)] bg-transparent px-3 py-2 text-sm"
                  value={format}
                  onChange={(e) => setFormat(e.target.value as YaraneExportFormat)}
                >
                  {formats.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.labelFa}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="btn btn-primary w-full justify-center"
                disabled={busy || !canDownload}
                onClick={requestDownload}
              >
                {busy ? <LoadingSpinner size="sm" inline /> : null}
                {fromDraft ? "دانلود پیش‌نویس" : "دانلود"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
      <DiskettePartitionDialog
        open={partitionOpen}
        titleId="yarane-list-partition-title"
        subtitle={
          YARANE_EXPORT_FORMATS.find((item) => item.id === format)?.labelFa
        }
        rows={rows || payedRowsHint}
        partSize={activePartSize}
        sizeLocked={isMohebFormat(format)}
        busy={busy}
        error={localError}
        onPartSize={setPartSize}
        onBack={() => setPartitionOpen(false)}
        onConfirm={() => void startDownload(activePartSize)}
      />
    </>
  );
}
