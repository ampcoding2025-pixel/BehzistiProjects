"use client";

import type { ExecutiveKpi, KpiFeasibility } from "@/lib/api";
import { MagicPenButton } from "@/components/MagicPenButton";
import { cn, formatFaNumber, formatFaPercent } from "@/lib/utils";
import { TrendingDown, TrendingUp } from "lucide-react";

function formatValue(kpi: ExecutiveKpi) {
  if (kpi.feasibility === "unavailable" || kpi.value == null) return "—";
  if (kpi.unit === "percent") return formatFaPercent(kpi.value);
  if (kpi.unit === "days") return formatFaNumber(kpi.value, 1);
  return formatFaNumber(kpi.value);
}

function unitLabel(kpi: ExecutiveKpi): string | null {
  if (kpi.unit === "percent") return "درصد";
  if (kpi.unit === "days") return "روز";
  if (kpi.unit === "count") return "تعداد";
  return null;
}

const feasibilityLabel: Partial<Record<KpiFeasibility, string>> = {
  needs_rules: "تعریف ناقص",
  unavailable: "داده ندارد",
  illustrative: "نمونه نمایشی",
};

const feasibilityStyle: Partial<Record<KpiFeasibility, string>> = {
  needs_rules: "bg-amber-50 text-amber-900",
  unavailable: "bg-slate-50 text-slate-500",
  illustrative: "bg-slate-100 text-slate-600",
};

export function KpiCard({
  kpi,
  onOpen,
  selected,
  className,
}: {
  kpi: ExecutiveKpi;
  onOpen?: (id: string) => void;
  selected?: boolean;
  className?: string;
}) {
  const hasDelta = typeof kpi.deltaPercent === "number" && Number.isFinite(kpi.deltaPercent);
  const up = (kpi.deltaPercent ?? 0) >= 0;
  const unit = unitLabel(kpi);

  return (
    <button
      type="button"
      onClick={() => onOpen?.(kpi.id)}
      aria-pressed={selected || undefined}
      title="برای شروع تحقیق هوشمند روی کارت یا قلم جادویی کلیک کنید"
      className={cn(
        "relative w-full cursor-pointer rounded-lg border border-[var(--border)] bg-white p-4 pt-5 text-right transition hover:border-slate-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700",
        selected && "border-sky-500 bg-sky-50/40",
        className,
      )}
    >
      <span className="absolute left-2 top-2">
        <MagicPenButton
          nested
          title="تحقیق هوشمند این شاخص"
          onClick={() => onOpen?.(kpi.id)}
        />
      </span>
      <div className="flex items-start justify-between gap-2 pl-10">
        <div className="min-w-0 flex-1 text-xs leading-5 text-[var(--muted)]">{kpi.label}</div>
        {kpi.feasibility && feasibilityLabel[kpi.feasibility] ? (
          <span
            className={cn(
              "shrink-0 rounded px-1.5 py-0.5 text-xs font-medium",
              feasibilityStyle[kpi.feasibility],
            )}
          >
            {feasibilityLabel[kpi.feasibility]}
          </span>
        ) : null}
      </div>
      <div className="mt-2 text-xl font-bold tracking-tight text-slate-900">{formatValue(kpi)}</div>
      {unit ? <div className="mt-1 text-xs text-slate-500">{unit}</div> : null}
      {hasDelta ? (
        <div
          className={cn(
            "mt-3 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium",
            up ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700",
          )}
        >
          {up ? <TrendingUp className="h-3.5 w-3.5" aria-hidden /> : <TrendingDown className="h-3.5 w-3.5" aria-hidden />}
          {formatFaPercent(Math.abs(kpi.deltaPercent!))}
        </div>
      ) : null}
      {kpi.target?.targetValue != null ? (
        <p
          className={cn(
            "mt-2 text-xs",
            kpi.missesTarget ? "font-medium text-rose-700" : "text-slate-500",
          )}
        >
          هدف: {kpi.unit === "percent" ? formatFaPercent(kpi.target.targetValue) : formatFaNumber(kpi.target.targetValue)}
          {kpi.gapToTarget != null ? ` · فاصله ${formatFaNumber(kpi.gapToTarget, 1)}` : null}
        </p>
      ) : null}
    </button>
  );
}
