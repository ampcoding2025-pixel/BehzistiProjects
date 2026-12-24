"use client";

type Props = {
  open: boolean;
  titleId: string;
  subtitle?: string;
  rows: number;
  partSize: number;
  busy?: boolean;
  error?: string | null;
  /** Moheb downloads use the admin default; the number cannot be edited here. */
  sizeLocked?: boolean;
  onPartSize: (size: number) => void;
  onBack: () => void;
  onConfirm: () => void;
};

/** Partition size must be entered before any diskette format is downloaded. */
export function DiskettePartitionDialog(props: Props) {
  const {
    open,
    titleId,
    subtitle,
    rows,
    partSize,
    busy,
    error,
    sizeLocked = false,
    onPartSize,
    onBack,
    onConfirm,
  } = props;
  if (!open) return null;

  const size = Math.max(0, Math.floor(partSize) || 0);
  const safeRows = Math.max(0, rows || 0);
  const parts = size > 0 && safeRows > size ? Math.ceil(safeRows / size) : 1;

  return (
    <div
      className="fixed inset-0 z-[60] grid place-items-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={onBack}
    >
      <div
        className="w-full max-w-md max-h-[85vh] overflow-hidden rounded-2xl bg-white shadow-xl border border-[var(--line)] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-[var(--line)] flex items-start justify-between gap-3">
          <div>
            <h2 id={titleId} className="font-semibold text-lg">
              پارتیشن‌بندی دانلود
            </h2>
            <p className="text-xs text-[var(--ink-soft)] mt-1">
              {subtitle || "قبل از دانلود، اندازه هر پارتیشن را وارد کنید"}
              {safeRows > 0
                ? ` · ${safeRows.toLocaleString("fa-IR")} ردیف`
                : ""}
            </p>
          </div>
          <button type="button" className="btn btn-ghost text-xs" onClick={onBack}>
            بستن
          </button>
        </div>
        <div className="p-4 space-y-3 text-sm">
          {error ? (
            <div className="rounded-lg border border-[var(--bad)]/30 bg-[#fde6e9]/50 px-3 py-2 text-xs leading-5">
              {error}
            </div>
          ) : null}
          <p className="text-xs text-[var(--ink-soft)] leading-5">
            {sizeLocked
              ? `اندازه پارتیشن محب ${size.toLocaleString("fa-IR")} ردیف است و در دانلود قابل تغییر نیست. فقط ادمین می‌تواند این پیش‌فرض را عوض کند.`
              : "اندازه پارتیشن باید بزرگ‌تر از صفر باشد. پیش‌فرض ۱۹٬۵۰۰ است چون محب حداکثر ۲۰٬۰۰۰ ردیف می‌پذیرد. اگر تعداد ردیف از این اندازه بیشتر باشد، فایل‌ها در یک ZIP تقسیم می‌شوند."}
          </p>
          <label className="flex flex-wrap items-center gap-2">
            <span className="text-[var(--ink-soft)]">اندازه پارتیشن</span>
            <input
              type="number"
              min={1}
              step={1000}
              className="w-32 rounded-lg border border-[var(--line)] px-2 py-1.5 bg-white"
              value={partSize || ""}
              readOnly={sizeLocked}
              disabled={sizeLocked}
              onChange={(e) =>
                onPartSize(Math.max(0, Math.floor(Number(e.target.value) || 0)))
              }
            />
            <span className="text-xs text-[var(--ink-soft)]">ردیف</span>
          </label>
          <p className="text-xs text-[var(--ink-soft)]">
            {size <= 0
              ? "برای شروع دانلود، اندازه پارتیشن را وارد کنید"
              : !safeRows
                ? `اندازه ${size.toLocaleString("fa-IR")} — پس از شمارش، تعداد پارتیشن نمایش داده می‌شود`
                : parts > 1
                  ? `پارتیشن ${parts.toLocaleString("fa-IR")} · هر کدام حداکثر ${size.toLocaleString("fa-IR")} ردیف از ${safeRows.toLocaleString("fa-IR")} ردیف`
                  : `یک فایل کافی است (کل ${safeRows.toLocaleString("fa-IR")} ردیف ≤ ${size.toLocaleString("fa-IR")})`}
          </p>
        </div>
        <div className="px-4 py-3 border-t border-[var(--line)] flex flex-wrap gap-2 justify-end">
          <button type="button" className="btn btn-ghost text-xs" onClick={onBack}>
            بازگشت
          </button>
          <button
            type="button"
            className="btn btn-primary text-xs"
            disabled={!!busy || size <= 0}
            onClick={onConfirm}
          >
            {busy ? "در حال دانلود…" : "شروع دانلود"}
          </button>
        </div>
      </div>
    </div>
  );
}
