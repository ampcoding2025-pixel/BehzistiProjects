"use client";

import { type ReactNode } from "react";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { TablePager } from "@/components/TablePager";
import { columnTitleFa } from "@/lib/reports/columns-fa";

function fmt(v: unknown) {
  if (v == null || v === "") return "—";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

export function FaDataTable({
  columns,
  rows,
  empty = "موردی یافت نشد",
  /** @deprecated ignored — tables no longer scroll internally */
  maxHeightClass: _maxHeightClass,
  onRowClick,
  activeRowKey,
  rowKey,
  page,
  totalPages,
  total,
  onPageChange,
  pageSize,
  onPageSizeChange,
  loading,
  columnTitles,
  renderCell,
}: {
  columns: string[];
  rows: Record<string, unknown>[];
  empty?: string;
  maxHeightClass?: string;
  onRowClick?: (row: Record<string, unknown>) => void;
  activeRowKey?: string | number | null;
  rowKey?: (row: Record<string, unknown>, index: number) => string | number;
  /** 1-based page for server-side pagination */
  page?: number;
  totalPages?: number;
  total?: number;
  onPageChange?: (page: number) => void;
  pageSize?: number;
  onPageSizeChange?: (pageSize: number) => void;
  loading?: boolean;
  /** Override header titles (already Persian preferred) */
  columnTitles?: Record<string, string>;
  renderCell?: (
    column: string,
    row: Record<string, unknown>,
    index: number,
  ) => ReactNode | undefined;
}) {
  void _maxHeightClass;
  const cols = columns.length ? columns : ["—"];
  const showPager =
    typeof page === "number" &&
    typeof totalPages === "number" &&
    typeof onPageChange === "function";

  function header(c: string) {
    if (c === "—") return "—";
    return columnTitles?.[c] || columnTitleFa(c);
  }

  const pager = showPager ? (
    <TablePager
      page={page!}
      totalPages={totalPages!}
      total={total}
      loading={loading}
      onPageChange={onPageChange!}
      pageSize={pageSize}
      onPageSizeChange={onPageSizeChange}
    />
  ) : null;

  return (
    <div className="space-y-2 w-full min-w-0">
      {pager}
      <div
        className={`requests-table w-full border border-[var(--line)] rounded-xl${
          loading && rows.length > 0 ? " opacity-60 pointer-events-none" : ""
        }`}
      >
        <table className="data">
          <thead>
            <tr>
              {cols.map((c) => (
                <th key={c}>{header(c)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={cols.length} className="text-center py-8">
                  {loading ? (
                    <LoadingSpinner label="در حال بارگذاری…" size="md" />
                  ) : (
                    empty
                  )}
                </td>
              </tr>
            ) : (
              rows.map((row, i) => {
                const key = rowKey ? rowKey(row, i) : i;
                const active =
                  activeRowKey != null && String(activeRowKey) === String(key);
                return (
                  <tr
                    key={String(key)}
                    className={
                      onRowClick
                        ? `cursor-pointer ${active ? "bg-[#e8f6f4]" : "hover:bg-[var(--paper)]"}`
                        : undefined
                    }
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                  >
                    {cols.map((c) => {
                      const custom = renderCell?.(c, row, i);
                      return (
                        <td key={c} className="wrap text-xs sm:text-sm">
                          {custom !== undefined
                            ? custom
                            : c === "—"
                              ? "—"
                              : fmt(row[c])}
                        </td>
                      );
                    })}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      {pager}
    </div>
  );
}
