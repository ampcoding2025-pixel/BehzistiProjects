"use client";

import { Fragment, useMemo, useState } from "react";
import type { YaraneCenterReportResult } from "@/lib/lab/yarane-center-report";

function faNum(n: number) {
  if (!Number.isFinite(n) || n === 0) return "—";
  return n.toLocaleString("fa-IR");
}

function bandTitle(report: YaraneCenterReportResult, amount: number) {
  const labeled = report.bandLabels?.[String(amount)]?.trim();
  if (labeled) return labeled;
  return amount.toLocaleString("fa-IR");
}

const PAGE_SIZE = 5;

/** فرم بودجه — preview table with 5-row pagination. */
export function YaraneCenterReportTable({
  report,
}: {
  report: YaraneCenterReportResult;
}) {
  const bands = report.bands;
  const cols = report.colLabels;
  const useGradeLabels = !!(
    report.bandLabels && Object.keys(report.bandLabels).length
  );
  const [page, setPage] = useState(1);
  const totalPages = Math.max(1, Math.ceil(report.rows.length / PAGE_SIZE) || 1);
  const safePage = Math.min(page, totalPages);
  const pageRows = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return report.rows.slice(start, start + PAGE_SIZE);
  }, [report.rows, safePage]);

  return (
    <div className="space-y-3">
      <h3 className="font-[family-name:var(--font-display)] text-lg leading-8 text-center">
        فرم بودجه
      </h3>
      <p className="text-sm text-center text-[var(--ink-soft)] leading-7">
        {report.title}
      </p>
      <div className="requests-table w-full border border-[var(--line)] rounded-xl overflow-x-auto">
        <table className="data text-xs">
          <thead>
            <tr>
              <th rowSpan={2}>ردیف</th>
              <th rowSpan={2}>نام استان</th>
              <th rowSpan={2}>نام مرکز</th>
              <th rowSpan={2}>{cols.nationalId}</th>
              <th rowSpan={2}>{cols.licenseNature}</th>
              <th rowSpan={2}>{cols.account}</th>
              {bands.map((b) => (
                <th key={`h-${b}`} colSpan={2}>
                  {bandTitle(report, b)}
                </th>
              ))}
              <th colSpan={2}>جمع کل</th>
            </tr>
            <tr>
              {bands.map((b) => (
                <Fragment key={`s-${b}`}>
                  <th>تعداد</th>
                  <th dir="ltr">
                    {useGradeLabels ? b.toLocaleString("fa-IR") : "مبلغ"}
                  </th>
                </Fragment>
              ))}
              <th>تعداد</th>
              <th>مبلغ</th>
            </tr>
          </thead>
          <tbody>
            {pageRows.map((r) => (
              <tr key={r.rowNo}>
                <td>{r.rowNo.toLocaleString("fa-IR")}</td>
                <td>{r.province || "—"}</td>
                <td>{r.center || "—"}</td>
                <td dir="ltr">{r.nationalId || "—"}</td>
                <td>{r.licenseNature || "—"}</td>
                <td dir="ltr">{r.account || "—"}</td>
                {bands.map((b) => {
                  const cell = r.bands[String(b)];
                  return (
                    <Fragment key={`${r.rowNo}-${b}`}>
                      <td dir="ltr">{faNum(cell?.count || 0)}</td>
                      <td dir="ltr">{faNum(cell?.money || 0)}</td>
                    </Fragment>
                  );
                })}
                <td dir="ltr">{faNum(r.totalCount)}</td>
                <td dir="ltr">{faNum(r.totalMoney)}</td>
              </tr>
            ))}
            {!pageRows.length ? (
              <tr>
                <td colSpan={6 + bands.length * 2 + 2}>ردیفی نیست</td>
              </tr>
            ) : null}
          </tbody>
          <tfoot>
            <tr className="font-semibold border-t border-[var(--line)]">
              <td colSpan={6}>جمع کل فرم</td>
              {bands.map((b) => {
                const cell = report.totals.bands[String(b)];
                return (
                  <Fragment key={`t-${b}`}>
                    <td dir="ltr">{faNum(cell?.count || 0)}</td>
                    <td dir="ltr">{faNum(cell?.money || 0)}</td>
                  </Fragment>
                );
              })}
              <td dir="ltr">{faNum(report.totals.totalCount)}</td>
              <td dir="ltr">{faNum(report.totals.totalMoney)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] text-[var(--ink-soft)]">
          پیش‌نمایش {PAGE_SIZE.toLocaleString("fa-IR")}تایی · صفحه{" "}
          {safePage.toLocaleString("fa-IR")} از {totalPages.toLocaleString("fa-IR")} ·{" "}
          {report.rows.length.toLocaleString("fa-IR")} مرکز · ماه: {report.monthLabel}
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="btn btn-ghost text-xs"
            disabled={safePage <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            قبلی
          </button>
          <button
            type="button"
            className="btn btn-ghost text-xs"
            disabled={safePage >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          >
            بعدی
          </button>
        </div>
      </div>
    </div>
  );
}
