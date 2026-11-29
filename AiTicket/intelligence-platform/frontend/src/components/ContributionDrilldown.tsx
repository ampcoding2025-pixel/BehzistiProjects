"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import type { EChartsOption } from "echarts";
import { ChartCard } from "@/components/ChartCard";
import { EChart } from "@/components/EChart";
import { formatFaNumber, formatFaPercent } from "@/lib/utils";

type Row = { id?: number | null; name: string; value: number; share_percent?: number };

type LevelKey = "region" | "department" | "subject";

const CHARTS: { key: LevelKey; title: string }[] = [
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

function pickName(params: {
  name?: string;
  dataIndex?: number;
  data?: { name?: string } | string | number | null;
  componentType?: string;
}, rows: Row[]): string | null {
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
  rows: Row[];
  selected?: string;
  onSelect: (name: string) => void;
}) {
  const sliced = useMemo(() => rows.slice(0, 12), [rows]);
  const max = Math.max(1, ...sliced.map((r) => r.value));
  const option = useMemo(
    () => barOption(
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
        if (name) onSelectRef.current(name);
      },
    }),
    [],
  );

  const top = sliced[0];
  const selectedRow = selected ? sliced.find((r) => r.name === selected) : undefined;

  return (
    <ChartCard title={title}>
      {top ? (
        <p className="mb-2 text-[11px] leading-5 text-slate-600">
          بیشترین سهم: «{top.name}»
          {top.share_percent != null ? ` · حدود ${formatFaPercent(top.share_percent)}` : null}
          {` · ${formatFaNumber(top.value)} مورد`}
        </p>
      ) : null}
      <EChart option={option} height={240} onEvents={onEvents} />
      <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto">
        {sliced.map((r) => {
          const active = selected === r.name;
          return (
            <li key={`${r.id ?? r.name}`}>
              <button
                type="button"
                onClick={() => onSelect(r.name)}
                className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-right text-[11px] transition ${
                  active
                    ? "bg-teal-100 text-teal-950 ring-1 ring-teal-300"
                    : "bg-slate-50 text-slate-700 hover:bg-slate-100"
                }`}
              >
                <span
                  className="h-1.5 shrink-0 rounded-full bg-teal-500"
                  style={{ width: `${Math.max(8, (r.value / max) * 72)}px` }}
                  aria-hidden
                />
                <span className="min-w-0 flex-1 truncate font-medium">{r.name}</span>
                <span className="shrink-0 tabular-nums text-slate-500">
                  {formatFaNumber(r.value)}
                  {r.share_percent != null ? ` · ${formatFaPercent(r.share_percent)}` : ""}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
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
}: {
  region: Row[];
  department: Row[];
  subject: Row[];
}) {
  const [picked, setPicked] = useState<{ region?: string; department?: string; subject?: string }>({});

  const byKey: Record<LevelKey, Row[]> = {
    region,
    department,
    subject,
  };

  const trail = [
    picked.region ? `استان: ${picked.region}` : null,
    picked.department ? `واحد: ${picked.department}` : null,
    picked.subject ? `موضوع: ${picked.subject}` : null,
  ].filter(Boolean);

  const select = useCallback((key: LevelKey, name: string) => {
    setPicked((prev) => {
      if (prev[key] === name) {
        const next = { ...prev };
        delete next[key];
        return next;
      }
      return { ...prev, [key]: name };
    });
  }, []);

  return (
    <div className="space-y-3">
      {trail.length ? (
        <p className="rounded-md border border-teal-100 bg-teal-50/70 px-3 py-2 text-xs text-teal-950">
          مسیر تمرکز: {trail.join(" ← ")}
          <button type="button" className="mr-2 text-teal-800 underline" onClick={() => setPicked({})}>
            پاک کردن
          </button>
        </p>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-3">
        {CHARTS.map((c) => (
          <ChartPanel
            key={c.key}
            title={c.title}
            rows={byKey[c.key]}
            selected={picked[c.key]}
            onSelect={(name) => select(c.key, name)}
          />
        ))}
      </div>
    </div>
  );
}
