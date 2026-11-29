"use client";

export function FishboneToolbar({
  dirty,
  saving,
  onSave,
  onReset,
  verifiedCount,
}: {
  dirty: boolean;
  saving: boolean;
  onSave: () => void;
  onReset: () => void;
  verifiedCount: number;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
      <p className="text-xs text-slate-600">
        نمودار تعاملی علل ریشه‌ای · علل تأییدشده: <strong>{verifiedCount}</strong>
        {dirty ? <span className="mr-2 text-amber-700"> · تغییرات ذخیره‌نشده</span> : null}
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={onReset}
          className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-100"
        >
          بازگشت به گزارش نهایی
        </button>
        <button
          type="button"
          disabled={saving || !dirty}
          onClick={onSave}
          className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
        >
          {saving ? "در حال ذخیره…" : "ذخیره نمودار"}
        </button>
      </div>
    </div>
  );
}
