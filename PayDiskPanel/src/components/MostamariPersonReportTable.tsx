"use client";

import { useMemo, useState } from "react";
import { TablePager } from "@/components/TablePager";
import type { MostamariPersonReportResult } from "@/lib/lab/mostamari-person-report";

const SUPPLY_SHORT_FA: Record<number, string> = {
  51: "تحت سرپرستی پدر یا مادر زیستی",
  52: "تحت سرپرستی جد پدری",
  53: "خانواده جایگزین و فرزندان مستقل",
};

function faNum(n: number) {
  if (!Number.isFinite(n)) return "—";
  return n.toLocaleString("fa-IR");
}

const PAGE_SIZE = 10;

/** One person table, then supply count and amount summary. */
export function MostamariPersonReportTable({
  report,
}: {
  report: MostamariPersonReportResult;
}) {
  const sections =
    report.sections?.length > 0
      ? report.sections
      : [
          {
            supplyLocationId: report.supplyLocationIds[0] || 0,
            title: report.title,
            rows: report.rows,
            totalMoney: report.totalMoney,
            totalCount: report.totalCount,
            perPersonMoney: undefined,
            preview: report.preview,
          },
        ];
  const multi = report.multiSupply || sections.length > 1;
  const [page, setPage] = useState(1);
  const totalPages = Math.max(1, Math.ceil(report.rows.length / PAGE_SIZE) || 1);
  const safePage = Math.min(page, totalPages);
  const pageRows = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return report.rows.slice(start, start + PAGE_SIZE);
  }, [report.rows, safePage]);
  const colSpan = multi ? 8 : 7;

  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <p className="text-sm text-center font-semibold leading-7">
          {report.title}
        </p>
        <div className="requests-table w-full border border-[var(--line)] rounded-xl overflow-x-auto">
          <table className="data text-xs">
            <thead>
              <tr>
                <th>ردیف</th>
                {multi ? <th>محل تأمین</th> : null}
                <th>استان</th>
                <th>نام</th>
                <th>نام خانوادگی</th>
                <th>کد ملی</th>
                <th>شبای محاسبه شده</th>
                <th>مبلغ پرداختی</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((r) => (
                <tr key={`${r.supplyLocationId || 0}-${r.rowNo}`}>
                  <td>{faNum(r.rowNo)}</td>
                  {multi ? (
                    <td dir="ltr">
                      {r.supplyLocationId ? faNum(r.supplyLocationId) : "—"}
                    </td>
                  ) : null}
                  <td>{r.province || "—"}</td>
                  <td>{r.firstName || "—"}</td>
                  <td>{r.lastName || "—"}</td>
                  <td dir="ltr">{r.nid || "—"}</td>
                  <td dir="ltr">{r.sheba || "—"}</td>
                  <td dir="ltr">{faNum(r.money)}</td>
                </tr>
              ))}
              {!pageRows.length ? (
                <tr>
                  <td colSpan={colSpan}>ردیفی نیست</td>
                </tr>
              ) : null}
            </tbody>
            <tfoot>
              <tr className="font-semibold border-t border-[var(--line)]">
                <td colSpan={colSpan - 1}>جمع کل</td>
                <td dir="ltr">{faNum(report.totalMoney)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="text-[11px] text-[var(--ink-soft)]">
          پیش‌نمایش {PAGE_SIZE.toLocaleString("fa-IR")}تایی
          {report.preview ? ` از نمونه ${faNum(report.rows.length)}تایی` : ""} ·
          جمع {faNum(report.totalCount)} نفر
        </p>
        <TablePager
          page={safePage}
          totalPages={totalPages}
          total={report.rows.length}
          onPageChange={setPage}
        />
      </div>

      <div className="space-y-2">
        <h3 className="font-[family-name:var(--font-display)] text-lg leading-8">
          خلاصه محل تأمین
        </h3>
        <div className="requests-table w-full border border-[var(--line)] rounded-xl overflow-x-auto">
          <table className="data text-xs">
            <thead>
              <tr>
                <th>ردیف</th>
                <th>محل تأمین</th>
                <th>نوع سرپرستی</th>
                <th>تعداد</th>
                <th>مبلغ هر نفر</th>
                <th>جمع مبلغ</th>
              </tr>
            </thead>
            <tbody>
              {sections.map((s, i) => (
                <tr key={s.supplyLocationId}>
                  <td>{faNum(i + 1)}</td>
                  <td dir="ltr">{faNum(s.supplyLocationId)}</td>
                  <td>
                    {SUPPLY_SHORT_FA[s.supplyLocationId] || s.title || "—"}
                  </td>
                  <td dir="ltr">{faNum(s.totalCount)}</td>
                  <td dir="ltr">
                    {s.perPersonMoney === undefined
                      ? "—"
                      : s.perPersonMoney === null
                        ? "متغیر"
                        : faNum(s.perPersonMoney)}
                  </td>
                  <td dir="ltr">{faNum(s.totalMoney)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-semibold border-t border-[var(--line)]">
                <td colSpan={3}>جمع کل</td>
                <td dir="ltr">{faNum(report.totalCount)}</td>
                <td />
                <td dir="ltr">{faNum(report.totalMoney)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
}
