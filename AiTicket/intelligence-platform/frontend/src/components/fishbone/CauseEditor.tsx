"use client";

import { useEffect } from "react";
import { CAUSE_STATUS_FA, faEvidenceKind } from "@/lib/faLabels";
import type { CauseStatus, FishboneCause } from "@/types/fishbone";
import { STATUS_COLORS } from "@/types/fishbone";

export function CauseEditor({
  cause,
  onChange,
  onDelete,
  onClose,
  onCreateAction,
}: {
  cause: FishboneCause;
  onChange: (changes: Partial<FishboneCause>) => void;
  onDelete: () => void;
  onClose: () => void;
  onCreateAction?: (cause: FishboneCause) => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cause-editor-title"
      onClick={onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-slate-200 bg-white p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-2">
          <h3 id="cause-editor-title" className="text-sm font-semibold text-slate-900">
            جزئیات علت
          </h3>
          <button
            type="button"
            className="rounded-md px-2 py-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            onClick={onClose}
            aria-label="بستن"
          >
            ✕
          </button>
        </div>

        <label className="mb-1 block text-xs font-medium text-slate-600">متن علت</label>
        <input
          value={cause.text}
          onChange={(e) => onChange({ text: e.target.value })}
          className="mb-3 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm"
        />

        <label className="mb-1 block text-xs font-medium text-slate-600">شواهد / یادداشت</label>
        <textarea
          value={cause.evidence || ""}
          onChange={(e) => onChange({ evidence: e.target.value })}
          className="mb-3 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm"
          rows={3}
          placeholder="چه شواهدی از این علت پشتیبانی می‌کند؟"
        />

        {cause.evidenceItems?.length ? (
          <div className="mb-3 rounded-md border border-slate-200 bg-white p-2">
            <p className="mb-1 text-[11px] font-semibold text-slate-600">شواهد پیوندخورده از تحقیق</p>
            <ul className="space-y-1 text-[11px] text-slate-700">
              {cause.evidenceItems.map((e) => (
                <li key={e.id}>
                  <span className="font-medium">[{faEvidenceKind(e.kind)}]</span> {e.claim}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <label className="mb-1 block text-xs font-medium text-slate-600">وضعیت بررسی</label>
        <div className="mb-3 flex flex-wrap gap-2">
          {(
            [
              { value: "hypothesis", label: "فرضیه" },
              { value: "verified", label: "تایید" },
              { value: "rejected", label: "رد" },
            ] as const
          ).map((s) => (
            <button
              key={s.value}
              type="button"
              onClick={() => onChange({ status: s.value as CauseStatus })}
              className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                cause.status === s.value
                  ? "bg-slate-900 text-white"
                  : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        <div className="mb-4 flex items-center gap-2 text-xs text-slate-600">
          <span
            className="inline-block h-2.5 w-2.5 rounded-full"
            style={{ background: STATUS_COLORS[cause.status] }}
          />
          {CAUSE_STATUS_FA[cause.status] || cause.status}
          {cause.departmentName ? <span className="text-slate-400">· {cause.departmentName}</span> : null}
        </div>

        <div className="flex flex-wrap gap-2">
          {cause.status === "verified" && onCreateAction ? (
            <button
              type="button"
              onClick={() => onCreateAction(cause)}
              className="rounded-md bg-teal-700 px-3 py-2 text-xs font-medium text-white hover:bg-teal-800"
            >
              تبدیل به اقدام بهبود
            </button>
          ) : null}
          <button
            type="button"
            onClick={onDelete}
            className="rounded-md bg-rose-600 px-3 py-2 text-xs font-medium text-white hover:bg-rose-700"
          >
            حذف علت
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 hover:bg-slate-50"
          >
            بستن
          </button>
        </div>
      </div>
    </div>
  );
}
