"use client";

import { useCallback, useMemo, useRef } from "react";
import type { EChartsOption } from "echarts";
import { ChartCard } from "@/components/ChartCard";
import { EChart } from "@/components/EChart";
import { formatFaNumber, formatFaPercent } from "@/lib/utils";

export type ContributionRow = {
  id?: number | null;
  name: string;
  value: number;
  share_percent?: number;
  rate_percent?: number;
  volume_share_percent?: number;
  deviationPullVsTargetPp?: number;
  measureType?: string;
};

export type DrillLevel = "region" | "department" | "subject";

export type DrillSelection = {
  region?: ContributionRow;
  department?: ContributionRow;
  subject?: ContributionRow;
};

const CHARTS: { key: DrillLevel; title: string }[] = [
  { key: "region", title: "استان‌ها" },
  { key: "department", title: "واحدهای سازمانی" },
  { key: "subject", title: "موضوعات" },
];

function barOption(
  rows: { name: string; value: number }[],
  selectedName?: string | null,
): EChartsOption {
  return {
    grid: { left: 12, right: 28, top: 8, bottom: 8, containLabel: true },
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
    xAxis: { type: "value" },
    yAxis: {
      type: "category",
      inverse: true,
      data: rows.map((r) => r.name),
      axisLabel: { width: 140, overflow: "truncate" },
      triggerEvent: true,
    },
    series: [
      {
        name: "شکایت",
        type: "bar",
        barMaxWidth: 22,
        cursor: "pointer",
        data: rows.map((r) => ({
          name: r.name,
          value: r.value,
          itemStyle: {
            color: selectedName && r.name === selectedName ? "#0f766e" : "#14b8a6",
            borderRadius: [0, 4, 4, 0],
          },
        })),
      },
    ],
  };
}

function pickName(
  params: {
    name?: string;
    dataIndex?: number;
    data?: { name?: string } | string | number | null;
    componentType?: string;
  },
  rows: ContributionRow[],
): string | null {
  if (params?.data && typeof params.data === "object" && typeof params.data.name === "string") {
    return params.data.name;
  }
  if (typeof params?.name === "string" && params.name) return params.name;
  if (typeof params?.dataIndex === "number" && rows[params.dataIndex]) {
    return rows[params.dataIndex]!.name;
  }
  return null;
}

function ChartPanel({
  title,
  rows,
  selected,
  onSelect,
}: {
  title: string;
  rows: ContributionRow[];
  selected?: string;
  onSelect: (row: ContributionRow) => void;
}) {
  const sliced = useMemo(() => rows.slice(0, 12), [rows]);
  const option = useMemo(
    () =>
      barOption(
        sliced.map((r) => ({ name: r.name, value: r.value })),
        selected,
      ),
    [sliced, selected],
  );

  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const slicedRef = useRef(sliced);
  slicedRef.current = sliced;

  const onEvents = useMemo(
    () => ({
      click: (params: {
        name?: string;
        dataIndex?: number;
        data?: { name?: string } | string | number | null;
        componentType?: string;
      }) => {
        const name = pickName(params, slicedRef.current);
        if (!name) return;
        const row = slicedRef.current.find((r) => r.name === name);
        if (row) onSelectRef.current(row);
      },
    }),
    [],
  );

  const top = sliced[0];
  const selectedRow = selected ? sliced.find((r) => r.name === selected) : undefined;
  const rateMode = sliced.some((r) => r.measureType === "kpi_rate");

  return (
    <ChartCard title={title}>
      {top ? (
        <p className="mb-2 text-[11px] leading-5 text-slate-600">
          {rateMode ? "بیشترین کشش انحراف: " : "بیشترین سهم: "}«{top.name}»
          {rateMode && top.rate_percent != null
            ? ` · نرخ ${formatFaPercent(top.rate_percent)}`
            : null}
          {rateMode && top.deviationPullVsTargetPp != null
            ? ` · کشش ${formatFaNumber(top.deviationPullVsTargetPp, 2)}`
            : null}
          {!rateMode && top.share_percent != null
            ? ` · حدود ${formatFaPercent(top.share_percent)}`
            : null}
          {!rateMode ? ` · ${formatFaNumber(top.value)} مورد` : null}
          <span className="text-slate-400"> — برای دریل، روی میله کلیک کنید</span>
        </p>
      ) : null}
      <EChart option={option} height={260} onEvents={onEvents} />
      {selectedRow ? (
        <p className="mt-2 rounded-md border border-teal-100 bg-teal-50/80 px-2.5 py-2 text-[11px] leading-5 text-teal-950">
          انتخاب: «{selectedRow.name}»
          {selectedRow.share_percent != null ? ` · سهم ${formatFaPercent(selectedRow.share_percent)}` : null}
          {` · ${formatFaNumber(selectedRow.value)} مورد`}
        </p>
      ) : null}
    </ChartCard>
  );
}

export function ContributionDrilldown({
  region,
  department,
  subject,
  selection,
  onSelectionChange,
  loading,
}: {
  region: ContributionRow[];
  department: ContributionRow[];
  subject: ContributionRow[];
  selection: DrillSelection;
  onSelectionChange: (next: DrillSelection) => void;
  loading?: boolean;
}) {
  const byKey: Record<DrillLevel, ContributionRow[]> = {
    region,
    department,
    subject,
  };

  const trail = [
    selection.region ? `استان: ${selection.region.name}` : null,
    selection.department ? `واحد: ${selection.department.name}` : null,
    selection.subject ? `موضوع: ${selection.subject.name}` : null,
  ].filter(Boolean);

  const select = useCallback(
    (key: DrillLevel, row: ContributionRow) => {
      const current = selection[key];
      const next: DrillSelection = { ...selection };
      if (current && current.name === row.name) {
        delete next[key];
      } else {
        next[key] = row;
        // Deeper dimensions reset when a higher one changes
        if (key === "region") {
          delete next.department;
          delete next.subject;
        } else if (key === "department") {
          delete next.subject;
        }
      }
      onSelectionChange(next);
    },
    [onSelectionChange, selection],
  );

  return (
    <div className={`space-y-3 ${loading ? "opacity-60" : ""}`}>
      {trail.length ? (
        <p className="rounded-md border border-teal-100 bg-teal-50/70 px-3 py-2 text-xs text-teal-950">
          مسیر دریل (فیلتر مشترک نمودارها): {trail.join(" ← ")}
          <button
            type="button"
            className="mr-2 text-teal-800 underline"
            onClick={() => onSelectionChange({})}
          >
            پاک کردن
          </button>
        </p>
      ) : (
        <p className="text-[11px] text-slate-500">
          با کلیک روی هر نمودار، بقیه نمودارهای مرتبط با همان فیلتر به‌روز می‌شوند.
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        {CHARTS.map((c) => (
          <ChartPanel
            key={c.key}
            title={c.title}
            rows={byKey[c.key]}
            selected={selection[c.key]?.name}
            onSelect={(row) => select(c.key, row)}
          />
        ))}
      </div>
    </div>
  );
}
