"use client";

import { useEffect, useMemo, useState } from "react";
import ReactECharts from "echarts-for-react";
import type { EChartsOption } from "echarts";
import { useChartTitle } from "@/components/ChartCard";

type ChartClickParams = {
  name?: string;
  dataIndex?: number;
  data?: { name?: string; value?: number } | string | number | null;
  componentType?: string;
};

export function EChart({
  option,
  height = 280,
  ariaLabel,
  emptyMessage = "داده‌ای برای نمایش نیست",
  onEvents,
}: {
  option: EChartsOption;
  height?: number;
  ariaLabel?: string;
  emptyMessage?: string;
  onEvents?: Record<string, (params: ChartClickParams) => void>;
}) {
  const chartTitle = useChartTitle();
  const label = ariaLabel ?? chartTitle ?? "نمودار تحلیلی";
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduceMotion(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  const series = option.series;
  const list = !series ? [] : Array.isArray(series) ? series : [series];
  const hasData = list.some((s) => {
    const data = (s as { data?: unknown }).data;
    return Array.isArray(data) ? data.length > 0 : true;
  });

  const merged: EChartsOption = useMemo(
    () => ({
      ...option,
      animation: reduceMotion ? false : option.animation !== false,
    }),
    [option, reduceMotion],
  );

  if (!hasData) {
    return (
      <div
        role="img"
        aria-label={label}
        className="flex items-center justify-center px-4 text-center text-sm text-[var(--muted)]"
        style={{ height, width: "100%" }}
      >
        {emptyMessage}
      </div>
    );
  }

  return (
    <div aria-label={label}>
      <ReactECharts
        option={merged}
        style={{ height, width: "100%", cursor: onEvents?.click ? "pointer" : undefined }}
        opts={{ renderer: "canvas" }}
        notMerge
        onEvents={onEvents as never}
      />
    </div>
  );
}
