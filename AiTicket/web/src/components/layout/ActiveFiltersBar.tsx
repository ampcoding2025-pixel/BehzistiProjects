"use client";

import { useDashboardFilters } from "@/data/DashboardFilterContext";
import { SUBJECT_CLASS_OPTIONS, type PeriodKey } from "@/data/filters";
import { formatFaDate, formatFaMonthLabel, formatFaNumber } from "@/lib/utils";

/** Static labels — avoid `periodToRange()` (uses `new Date`) during render/prerender */
const PERIOD_CHIP_LABELS: Record<PeriodKey, string> = {
  "1m": "ماه گذشته",
  all: "کل دوره تاریخی",
  "30d": "۳۰ روز اخیر",
  "90d": "۹۰ روز اخیر",
  ytd: "از ابتدای سال",
};

/** Sticky chip strip — stays visible while dashboard content scrolls. */
export function ActiveFiltersBar() {
  const { filters, labels } = useDashboardFilters();

  const classOption =
    SUBJECT_CLASS_OPTIONS.find((o) => o.id === filters.subjectClassId) ??
    (filters.subjectClassId != null
      ? {
          value: String(filters.subjectClassId),
          label: labels.subjectClass ?? `طبقه ${filters.subjectClassId}`,
          id: filters.subjectClassId,
        }
      : SUBJECT_CLASS_OPTIONS[0]);
  const periodLabel = PERIOD_CHIP_LABELS[filters.period];

  return (
    <div
      className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] bg-white/95 px-5 py-2 shadow-sm backdrop-blur supports-[backdrop-filter]:bg-white/90"
      aria-label="فیلترهای فعال"
    >
      <span className="text-xs text-slate-500">فیلترهای فعال:</span>
      <span className="rounded bg-slate-100 px-2 py-1 text-xs font-medium text-slate-800">
        بازه: {periodLabel}
      </span>
      <span className="rounded bg-slate-100 px-2 py-1 text-xs font-medium text-slate-800">
        طبقه: {classOption.label}
      </span>
      {filters.channelId != null ? (
        <span className="rounded bg-sky-50 px-2 py-1 text-xs font-medium text-sky-900">
          کانال: {labels.channel ?? formatFaNumber(filters.channelId)}
        </span>
      ) : null}
      {filters.regionId != null ? (
        <span className="rounded bg-sky-50 px-2 py-1 text-xs font-medium text-sky-900">
          استان: {labels.region ?? formatFaNumber(filters.regionId)}
        </span>
      ) : null}
      {filters.subjectGroupId != null ? (
        <span className="rounded bg-sky-50 px-2 py-1 text-xs font-medium text-sky-900">
          گروه: {labels.subjectGroup ?? formatFaNumber(filters.subjectGroupId)}
        </span>
      ) : null}
      {filters.from && filters.to ? (
        <span className="rounded bg-sky-50 px-2 py-1 text-xs font-medium text-sky-900">
          ماه:{" "}
          {labels.month
            ? formatFaMonthLabel(labels.month)
            : `${formatFaDate(filters.from)} → ${formatFaDate(filters.to)}`}
        </span>
      ) : null}
      <span className="rounded border border-dashed border-slate-300 px-2 py-1 text-xs text-slate-400">
        واحد: همه (غیرفعال)
      </span>
    </div>
  );
}
