"use client";

import { useMemo, useState } from "react";
import type {
  MostamariPersonReportResult,
  MostamariPersonReportSection,
} from "@/lib/lab/mostamari-person-report";

const SUPPLY_SHORT_FA: Record<number, string> = {
  51: "تحت سرپرستی پدر یا مادر زیستی",
  52: "تحت سرپرستی جد پدری",
  53: "خانواده جایگزین و فرزندان مستقل",
};

function faNum(n: number) {
  if (!Number.isFinite(n)) return "—";
  return n.toLocaleString("fa-IR");
}

const PAGE_SIZE = 5;

function PersonFormatTable({ section }: { section: MostamariPersonReportSection }) {
  const [page, setPage] = useState(1);
  const totalPages = Math.max(
    1,
    Math.ceil(section.rows.length / PAGE_SIZE) || 1,
  );
  const safePage = Math.min(page, totalPages);
  const pageRows = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return section.rows.slice(start, start + PAGE_SIZE);
  }, [section.rows, safePage]);

  return (
    <div className="space-y-3">
      <p className="text-sm text-center font-semibold leading-7">
        {section.title}
      </p>
      <div className="requests-table w-full border border-[var(--line)] rounded-xl overflow-x-auto">
        <table className="data text-xs">
          <thead>
            <tr>
              <th>ردیف</th>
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
              <tr key={`${section.supplyLocationId}-${r.rowNo}`}>
                <td>{faNum(r.rowNo)}</td>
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
                <td colSpan={7}>ردیفی نیست</td>
              </tr>
            ) : null}
          </tbody>
          <tfoot>
            <tr className="font-semibold border-t border-[var(--line)]">
              <td colSpan={6}>جمع کل</td>
              <td dir="ltr">{faNum(section.totalMoney)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] text-[var(--ink-soft)]">
          پیش‌نمایش {PAGE_SIZE.toLocaleString("fa-IR")}تایی
          {section.preview
            ? ` از نمونه ${faNum(section.rows.length)}تایی`
            : ""}{" "}
          · صفحه {faNum(safePage)} از {faNum(totalPages)} · جمع{" "}
          {faNum(section.totalCount)} نفر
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

/** Summary per supply + titled person-format tables (5-row pagination). */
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
            preview: report.preview,
          } satisfies MostamariPersonReportSection,
        ];

  return (
    <div className="space-y-5">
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
                <th>جمع مبلغ</th>
              </tr>
            </thead>
            <tbody>
              {sections.map((s, i) => (
                <tr key={s.supplyLocationId}>
                  <td>{faNum(i + 1)}</td>
                  <td dir="ltr">{faNum(s.supplyLocationId)}</td>
                  <td>
                    {SUPPLY_SHORT_FA[s.supplyLocationId] ||
                      s.title ||
                      "—"}
                  </td>
                  <td dir="ltr">{faNum(s.totalCount)}</td>
                  <td dir="ltr">{faNum(s.totalMoney)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-semibold border-t border-[var(--line)]">
                <td colSpan={3}>جمع کل</td>
                <td dir="ltr">{faNum(report.totalCount)}</td>
                <td dir="ltr">{faNum(report.totalMoney)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      <div className="space-y-6">
        <h3 className="font-[family-name:var(--font-display)] text-lg leading-8 text-center">
          فرم گزارش
        </h3>
        {sections.map((s) => (
          <div
            key={s.supplyLocationId}
            className="rounded-xl border border-[var(--line)] p-4"
          >
            <PersonFormatTable section={s} />
          </div>
        ))}
      </div>
    </div>
  );
}
