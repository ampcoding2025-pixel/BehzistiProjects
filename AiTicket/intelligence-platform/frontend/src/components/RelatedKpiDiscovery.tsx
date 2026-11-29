"use client";

import type { RelatedKpiMeta } from "@/lib/api";
import { formatFaNumber, formatFaPercent } from "@/lib/utils";

export function RelatedKpiDiscovery({
  items,
  primaryId,
  onSelect,
  busyId,
}: {
  items: RelatedKpiMeta[];
  primaryId: string;
  onSelect?: (kpiId: string) => void;
  busyId?: string | null;
}) {
  const rows = items.filter((r) => r.id);
  if (!rows.length) return null;

  return (
    <div className="space-y-2">
      <p className="text-[11px] leading-5 text-slate-600">
        عامل KPI این شاخص‌ها را برای <span className="font-medium text-slate-800">ریشه‌یابی</span> کشف
        کرده است (خانواده معنایی، یال تشخیصی، فاصله از هدف مشترک، یا هم‌حرکتی نامطلوب). روی هر کارت کلیک
        کنید تا گزارش همان شاخص باز شود.
      </p>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map((r) => {
          const active = r.id === primaryId || r.isPrimary;
          const busy = busyId === r.id;
          return (
            <button
              key={r.id}
              type="button"
              disabled={busy || !onSelect}
              onClick={() => onSelect?.(r.id)}
              className={`rounded-lg border p-3 text-right transition ${
                active
                  ? "border-teal-500 bg-teal-50 shadow-sm"
                  : r.missesTarget
                    ? "border-amber-200 bg-amber-50/60 hover:border-amber-300"
                    : "border-slate-200 bg-white hover:border-slate-300"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-sm font-semibold text-slate-900">{r.label}</span>
                {active ? (
                  <span className="rounded bg-teal-100 px-1.5 py-0.5 text-[10px] text-teal-900">اصلی</span>
                ) : r.missesTarget ? (
                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] text-amber-900">خارج از هدف</span>
                ) : (
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">مرتبط</span>
                )}
              </div>
              <div className="mt-2 text-xl font-bold tabular-nums text-slate-900">
                {r.value != null
                  ? r.unit === "percent"
                    ? formatFaPercent(r.value)
                    : formatFaNumber(r.value, 1)
                  : "—"}
              </div>
              <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500">
                {r.gapToTarget != null ? <span>فاصله: {formatFaNumber(r.gapToTarget, 1)}</span> : null}
                {r.deltaPercent != null ? <span>تغییر: {formatFaPercent(r.deltaPercent)}</span> : null}
              </div>
              {r.whyRelated?.length ? (
                <ul className="mt-2 space-y-0.5 text-[10px] leading-4 text-slate-500">
                  {r.whyRelated.slice(0, 3).map((w) => (
                    <li key={w}>· {w}</li>
                  ))}
                </ul>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}
