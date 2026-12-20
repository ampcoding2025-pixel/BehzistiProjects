"use client";

import { useEffect, useState } from "react";
import { LoadingSpinner } from "@/components/LoadingSpinner";

/** Build page list with ellipsis: 1 … 4 5 6 … 20 */
export function pageWindow(current: number, total: number): Array<number | "…"> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const set = new Set<number>();
  set.add(1);
  set.add(total);
  for (let p = current - 1; p <= current + 1; p++) {
    if (p >= 1 && p <= total) set.add(p);
  }
  if (current <= 3) {
    set.add(2);
    set.add(3);
    set.add(4);
  }
  if (current >= total - 2) {
    set.add(total - 1);
    set.add(total - 2);
    set.add(total - 3);
  }
  const sorted = [...set].sort((a, b) => a - b);
  const out: Array<number | "…"> = [];
  for (let i = 0; i < sorted.length; i++) {
    const n = sorted[i]!;
    if (i > 0 && n - sorted[i - 1]! > 1) out.push("…");
    out.push(n);
  }
  return out;
}

function toFaDigits(n: number | string) {
  return String(n).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]!);
}

function parsePageInput(raw: string) {
  const ascii = raw
    .trim()
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[^\d]/g, "");
  if (!ascii) return NaN;
  return Number(ascii);
}

export function TablePager({
  page,
  totalPages,
  total,
  loading,
  onPageChange,
  pageSize,
  pageSizeOptions = [10, 20, 50],
  onPageSizeChange,
  pageSizeLabel = "تعداد در صفحه",
  compactPageSize = false,
}: {
  page: number;
  totalPages: number;
  total?: number;
  loading?: boolean;
  onPageChange: (page: number) => void;
  pageSize?: number;
  pageSizeOptions?: number[];
  onPageSizeChange?: (pageSize: number) => void;
  pageSizeLabel?: string;
  compactPageSize?: boolean;
}) {
  const pages = Math.max(1, totalPages);
  const current = Math.min(pages, Math.max(1, page));
  const [goto, setGoto] = useState(toFaDigits(current));

  useEffect(() => {
    setGoto(toFaDigits(current));
  }, [current]);

  function goToPage(raw: string | number) {
    const n = typeof raw === "number" ? raw : parsePageInput(String(raw));
    if (!Number.isFinite(n)) {
      setGoto(toFaDigits(current));
      return;
    }
    const next = Math.min(pages, Math.max(1, Math.floor(n)));
    if (next !== current) onPageChange(next);
    setGoto(toFaDigits(next));
  }

  const windowPages = pageWindow(current, pages);

  return (
    <div className="table-pager" dir="ltr">
      <div className="table-pager__side table-pager__side--start" dir="rtl">
        {typeof total === "number" ? (
          <span>{total.toLocaleString("fa-IR")} ردیف</span>
        ) : (
          <span />
        )}
        {loading ? <LoadingSpinner label={null} size="sm" inline /> : null}
        {onPageSizeChange && pageSize ? (
          <label
            className={`table-pager__size${compactPageSize ? " is-compact" : ""}`}
          >
            <span>در صفحه</span>
            <select
              className="ui-select"
              value={pageSize}
              disabled={loading}
              aria-label={pageSizeLabel}
              onChange={(e) => {
                const next = Number(e.target.value) || pageSizeOptions[0] || 10;
                if (next !== pageSize) onPageSizeChange(next);
              }}
            >
              {pageSizeOptions.map((n) => (
                <option key={n} value={n}>
                  {n.toLocaleString("fa-IR")}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>

      <div className="table-pager__center" dir="ltr">
        <button
          type="button"
          className="table-pager__btn"
          disabled={current <= 1 || loading}
          aria-label="صفحه قبل"
          onClick={() => onPageChange(Math.max(1, current - 1))}
        >
          ‹
        </button>

        <div className="table-pager__nums">
          {windowPages.map((item, i) =>
            item === "…" ? (
              <span key={`e-${i}`} className="table-pager__ellipsis">
                …
              </span>
            ) : (
              <button
                key={item}
                type="button"
                className={`table-pager__num${item === current ? " is-active" : ""}`}
                disabled={loading || item === current}
                aria-current={item === current ? "page" : undefined}
                onClick={() => onPageChange(item)}
              >
                {toFaDigits(item)}
              </button>
            ),
          )}
        </div>

        <button
          type="button"
          className="table-pager__btn"
          disabled={current >= pages || loading}
          aria-label="صفحه بعد"
          onClick={() => onPageChange(current + 1)}
        >
          ›
        </button>
      </div>

      <div className="table-pager__side table-pager__side--end" dir="rtl">
        <label className="table-pager__goto">
          <span>برو به</span>
          <input
            type="text"
            inputMode="numeric"
            dir="ltr"
            lang="fa"
            value={goto}
            disabled={loading || pages <= 1}
            onChange={(e) => {
              const ascii = e.target.value
                .replace(/[^\d۰-۹٠-٩]/g, "")
                .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
                .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
              setGoto(toFaDigits(ascii));
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                goToPage(goto);
              }
            }}
            onBlur={() => goToPage(goto)}
            aria-label="شماره صفحه"
          />
        </label>
      </div>
    </div>
  );
}
