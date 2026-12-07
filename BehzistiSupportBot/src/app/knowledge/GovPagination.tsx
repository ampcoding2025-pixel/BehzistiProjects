"use client";

function getPageItems(current: number, total: number): Array<number | "…"> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const items: Array<number | "…"> = [];
  const push = (n: number | "…") => {
    if (items[items.length - 1] !== n) items.push(n);
  };
  push(1);
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) push("…");
  for (let i = start; i <= end; i++) push(i);
  if (end < total - 1) push("…");
  push(total);
  return items;
}

type Props = {
  page: number;
  totalPages: number;
  rtl?: boolean;
  onChange: (page: number) => void;
};

export function GovPagination({ page, totalPages, rtl = true, onChange }: Props) {
  if (totalPages < 1) return null;
  const safePage = Math.min(Math.max(1, page), totalPages);
  const pages = getPageItems(safePage, totalPages);
  const fmt = (n: number) => (rtl ? n.toLocaleString("fa-IR") : String(n));

  return (
    <div className="kn-gov__pagination kn-gov__pagination--center" dir={rtl ? "rtl" : "ltr"}>
      <div className="kn-gov__pagination-actions" role="navigation">
        <button
          type="button"
          className="kn-gov__pagination-btn kn-gov__pagination-btn--icon"
          disabled={safePage <= 1}
          aria-label={rtl ? "قبلی" : "Previous"}
          onClick={() => onChange(Math.max(1, safePage - 1))}
        >
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
            <path
              fill="currentColor"
              d={rtl ? "M9 6l6 6-6 6" : "M15 6l-6 6 6 6"}
            />
          </svg>
        </button>
        {pages.map((item, idx) =>
          item === "…" ? (
            <span key={`e-${idx}`} className="kn-gov__pagination-ellipsis">
              …
            </span>
          ) : (
            <button
              key={item}
              type="button"
              className={`kn-gov__pagination-btn kn-gov__pagination-btn--page${
                item === safePage ? " is-active" : ""
              }`}
              aria-current={item === safePage ? "page" : undefined}
              onClick={() => onChange(item)}
            >
              {fmt(item)}
            </button>
          ),
        )}
        <button
          type="button"
          className="kn-gov__pagination-btn kn-gov__pagination-btn--icon"
          disabled={safePage >= totalPages}
          aria-label={rtl ? "بعدی" : "Next"}
          onClick={() => onChange(Math.min(totalPages, safePage + 1))}
        >
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
            <path
              fill="currentColor"
              d={rtl ? "M15 6l-6 6 6 6" : "M9 6l6 6-6 6"}
            />
          </svg>
        </button>
      </div>
    </div>
  );
}
