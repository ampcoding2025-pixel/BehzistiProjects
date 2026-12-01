"use client";

import { formatFaNumber, formatFaPercent } from "@/lib/utils";

export type RateRow = {
  id?: number | null;
  name: string;
  value?: number;
  share_percent?: number;
  rate_percent?: number;
  volume_share_percent?: number;
  deviationPullVsTargetPp?: number;
  measureType?: string;
  numerator?: number;
  denominator?: number;
};

function isRate(rows: RateRow[]): boolean {
  return rows.some((r) => r.measureType === "kpi_rate" || r.rate_percent != null);
}

export function RateContributionTable({
  title,
  rows,
  measure,
}: {
  title: string;
  rows: RateRow[];
  measure?: string;
}) {
  if (!rows.length) return null;
  const rateMode = measure === "kpi_rate" || isRate(rows);
  const sliced = rows.slice(0, 10);

  return (
    <div className="overflow-x-auto rounded-lg border border-slate-100">
      <div className="border-b border-slate-100 bg-slate-50/80 px-3 py-2 text-xs font-semibold text-slate-800">
        {title}
        <span className="mr-2 font-normal text-slate-500">
          {rateMode ? "· کشش انحراف نرخ" : "· سهم حجمی"}
        </span>
      </div>
      <table className="min-w-full text-right text-xs">
        <thead className="bg-white text-slate-500">
          <tr>
            <th className="px-3 py-2 font-medium">نام</th>
            {rateMode ? (
              <>
                <th className="px-3 py-2 font-medium">نرخ</th>
                <th className="px-3 py-2 font-medium">کشش (واحد درصدی)</th>
                <th className="px-3 py-2 font-medium">سهم حجمی مخرج</th>
              </>
            ) : (
              <>
                <th className="px-3 py-2 font-medium">تعداد</th>
                <th className="px-3 py-2 font-medium">سهم</th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {sliced.map((r) => (
            <tr key={`${r.name}-${r.id ?? ""}`} className="border-t border-slate-50">
              <td className="px-3 py-2 text-slate-800">{r.name}</td>
              {rateMode ? (
                <>
                  <td className="px-3 py-2 tabular-nums">
                    {r.rate_percent != null ? formatFaPercent(r.rate_percent) : "—"}
                  </td>
                  <td className="px-3 py-2 tabular-nums">
                    {r.deviationPullVsTargetPp != null
                      ? formatFaNumber(r.deviationPullVsTargetPp, 2)
                      : "—"}
                  </td>
                  <td className="px-3 py-2 tabular-nums">
                    {r.volume_share_percent != null
                      ? formatFaPercent(r.volume_share_percent)
                      : r.share_percent != null
                        ? formatFaPercent(r.share_percent)
                        : "—"}
                  </td>
                </>
              ) : (
                <>
                  <td className="px-3 py-2 tabular-nums">
                    {r.value != null ? formatFaNumber(r.value, 0) : "—"}
                  </td>
                  <td className="px-3 py-2 tabular-nums">
                    {r.share_percent != null ? formatFaPercent(r.share_percent) : "—"}
                  </td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
