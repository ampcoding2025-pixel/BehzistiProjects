"use client";

import { useMemo } from "react";
import type { EChartsOption } from "echarts";
import { ChartCard } from "@/components/ChartCard";
import { EChart } from "@/components/EChart";
import type { InvestigationResponse } from "@/lib/api";
import { preferredChartFor, type PreferredChart } from "@/lib/kpiFamilies";
import { delayRawToDays, formatFaNumber, formatFaPercent } from "@/lib/utils";

function horizontalBar(rows: { name: string; value: number }[], seriesName: string): EChartsOption {
  const data = [...rows].slice(0, 10).reverse();
  return {
    grid: { left: 12, right: 24, top: 8, bottom: 8, containLabel: true },
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
    xAxis: { type: "value" },
    yAxis: {
      type: "category",
      data: data.map((r) => r.name),
      axisLabel: { width: 120, overflow: "truncate" },
    },
    series: [
      {
        name: seriesName,
        type: "bar",
        data: data.map((r) => r.value),
        itemStyle: { color: "#0f766e", borderRadius: [0, 4, 4, 0] },
        barMaxWidth: 20,
      },
    ],
  };
}

function lineTrend(labels: string[], values: (number | null)[], name: string): EChartsOption {
  return {
    grid: { left: 40, right: 16, top: 28, bottom: 32 },
    tooltip: { trigger: "axis" },
    xAxis: { type: "category", data: labels },
    yAxis: { type: "value", name: "٪", max: 100 },
    series: [
      {
        name,
        type: "line",
        data: values,
        smooth: true,
        color: "#0f766e",
      },
    ],
  };
}

function pickChart(
  kpiId: string,
  inv: InvestigationResponse,
): { title: string; subtitle?: string; option: EChartsOption } {
  const chart: PreferredChart =
    (inv.meta?.preferredChart as PreferredChart | undefined) || preferredChartFor(kpiId);
  const label = inv.kpi.label;

  if (chart === "reply-trend" && inv.deepDive?.series?.length) {
    return {
      title: `روند · ${label}`,
      subtitle: inv.deepDive.changepoint?.detected
        ? `نقطه تغییر: ${inv.deepDive.changepoint.label}`
        : undefined,
      option: lineTrend(
        inv.deepDive.series.map((r) => r.label),
        inv.deepDive.series.map((r) => r.value),
        label,
      ),
    };
  }

  if (chart === "subject-rate") {
    const rows = (inv.deepDive?.subjectDrill ?? inv.contribution.subject ?? [])
      .slice(0, 10)
      .map((r) => ({
        name: r.name,
        value: "value" in r && typeof r.value === "number" ? r.value : 0,
      }))
      .filter((r) => r.value > 0);
    if (rows.length) {
      return {
        title: `موضوعات · ${label}`,
        option: horizontalBar(rows, label),
      };
    }
  }

  if (chart === "process" && inv.process?.byStatus?.length) {
    return {
      title: `تأخیر فرایند · ${label}`,
      option: horizontalBar(
        inv.process.byStatus.slice(0, 8).map((r) => ({
          name: r.name,
          value: r.avgDelayDays ?? delayRawToDays(r.avgDelay),
        })),
        "روز",
      ),
    };
  }

  // Default / contribution: top departments as focus chart for this KPI context
  const dept = inv.contribution.department.slice(0, 10).map((r) => ({
    name: r.name,
    value: r.value,
  }));
  if (dept.length) {
    return {
      title: `تمرکز واحد · ${label}`,
      subtitle:
        inv.kpi.value != null
          ? `مقدار: ${
              inv.kpi.unit === "percent"
                ? formatFaPercent(inv.kpi.value)
                : formatFaNumber(inv.kpi.value)
            }`
          : undefined,
      option: horizontalBar(dept, label),
    };
  }

  const region = inv.contribution.region.slice(0, 10).map((r) => ({
    name: r.name,
    value: r.value,
  }));
  return {
    title: `تمرکز استان · ${label}`,
    option: horizontalBar(region, label),
  };
}

export function RelatedKpiCharts({
  primaryKpiId,
  bundle,
  loading,
}: {
  primaryKpiId: string;
  bundle: Record<string, InvestigationResponse>;
  loading?: boolean;
}) {
  const items = useMemo(() => {
    const primary = bundle[primaryKpiId];
    const relatedMeta = primary?.meta?.relatedKpis;
    const ids =
      relatedMeta?.map((r) => r.id) ||
      Object.keys(bundle).filter((id) => id === primaryKpiId || Boolean(bundle[id]));
    // Primary first, then siblings that have data
    const ordered = [
      primaryKpiId,
      ...ids.filter((id) => id !== primaryKpiId),
    ].filter((id, i, arr) => arr.indexOf(id) === i && bundle[id]);
    return ordered.map((id) => {
      const inv = bundle[id]!;
      const chart = pickChart(id, inv);
      return { id, inv, ...chart, isPrimary: id === primaryKpiId };
    });
  }, [bundle, primaryKpiId]);

  if (!items.length) return null;

  return (
    <div className={`space-y-3 ${loading ? "opacity-60" : ""}`}>
      <p className="text-[11px] leading-5 text-slate-500">
        شاخص‌های هم‌خانواده با نمودار مناسب هر کدام — همه با مسیر دریل مشترک بخش «کجا متمرکز است؟»
        هم‌تراز می‌شوند.
      </p>
      <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
        {items.map((item) => (
          <div
            key={item.id}
            className={
              item.isPrimary
                ? "rounded-xl ring-2 ring-teal-500/40 ring-offset-2 ring-offset-white"
                : undefined
            }
          >
            <ChartCard title={item.title} subtitle={item.subtitle}>
              <EChart option={item.option} height={240} />
            </ChartCard>
          </div>
        ))}
      </div>
    </div>
  );
}
