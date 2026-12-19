"use client";

import { useMemo, useState } from "react";
import type { MostamariMultiSupplyReport } from "@/lib/lab/mostamari-multi-supply-report";

function faNum(n: number) {
  if (!Number.isFinite(n)) return "—";
  return n.toLocaleString("fa-IR");
}

const PAGE_SIZE = 5;

/** Paid people with more than one open supply — 5-row preview pagination. */
export function MostamariMultiSupplyReportTable({
  report,
}: {
  report: MostamariMultiSupplyReport;
}) {
  const [page, setPage] = useState(1);
  const totalPages = Math.max(
    1,
    Math.ceil(report.rows.length / PAGE_SIZE) || 1,
  );
  const safePage = Math.min(page, totalPages);
  const pageRows = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return report.rows.slice(start, start + PAGE_SIZE);
  }, [report.rows, safePage]);

  return (
    <div className="space-y-3 rounded-xl border border-[var(--line)] p-4">
      <h3 className="font-[family-name:var(--font-display)] text-lg leading-8">
        افراد با چند محل تأمین
      </h3>
      <p className="text-[11px] text-[var(--ink-soft)] leading-5">
        افراد پرداخت‌شده در این تراکنش که هنوز بیش از یک محل تأمین باز دارند.
        ستون «محل تأمین» همهٔ شناسه‌های باز آن فرد را نشان می‌دهد.
      </p>
      <div className="requests-table w-full border border-[var(--line)] rounded-xl overflow-x-auto">
        <table className="data text-xs">
          <thead>
            <tr>
              <th>ردیف</th>
              <th>نام</th>
              <th>نام خانوادگی</th>
              <th>کد ملی</th>
              <th>محل پرداخت</th>
              <th>محل تأمین</th>
              <th>تعداد محل</th>
              <th>مبلغ این تراکنش</th>
            </tr>
          </thead>
          <tbody>
            {pageRows.map((r) => (
              <tr key={r.personId}>
                <td>{faNum(r.rowNo)}</td>
                <td>{r.firstName || "—"}</td>
                <td>{r.lastName || "—"}</td>
                <td dir="ltr">{r.nid || "—"}</td>
                <td dir="ltr">{r.paidSupplyId || "—"}</td>
                <td dir="ltr">{r.supplyIds || "—"}</td>
                <td dir="ltr">{faNum(r.supplyCount)}</td>
                <td dir="ltr">{faNum(r.moneySum)}</td>
              </tr>
            ))}
            {!pageRows.length ? (
              <tr>
                <td colSpan={8}>فردی با چند محل تأمین در این تراکنش نیست</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] text-[var(--ink-soft)]">
          پیش‌نمایش {PAGE_SIZE.toLocaleString("fa-IR")}تایی
          {report.preview
            ? ` از نمونه ${faNum(report.rows.length)}تایی`
            : ""}{" "}
          · صفحه {faNum(safePage)} از {faNum(totalPages)} · جمع{" "}
          {faNum(report.totalCount)} نفر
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
