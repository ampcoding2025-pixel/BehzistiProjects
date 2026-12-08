"use client";

import { useEffect, useRef, useState } from "react";
import type { CenterListFilters } from "@/lib/reports/center-filters";

type SuggestItem = {
  CenterId: number;
  CenterTitle: string;
  ProvinceTitle: string | null;
  CityTitle: string | null;
  IBN: string | null;
  NationalId: string | null;
  Account: string | null;
  label: string;
};

function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
      <path
        fill="currentColor"
        d="M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"
      />
    </svg>
  );
}

/** Global center search — placed above the table, not inside the filter sidebar. */
export function CenterSearchBox({
  value,
  filters,
  onChange,
  onApply,
  disabled,
}: {
  value: string;
  filters: CenterListFilters;
  onChange: (q: string) => void;
  onApply: (next: CenterListFilters) => void;
  disabled?: boolean;
}) {
  const [suggestions, setSuggestions] = useState<SuggestItem[]>([]);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (!boxRef.current?.contains(e.target as Node)) {
        setSuggestOpen(false);
      }
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  function scheduleSuggest(q: string) {
    if (timer.current) window.clearTimeout(timer.current);
    if (!q.trim()) {
      setSuggestions([]);
      setSuggestOpen(false);
      return;
    }
    timer.current = window.setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/reports/center-changes?action=suggest&q=${encodeURIComponent(q.trim())}`,
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) return;
        setSuggestions((data.suggestions || []) as SuggestItem[]);
        setSuggestOpen(true);
      } catch {
        /* ignore */
      }
    }, 220);
  }

  function submit(q = value) {
    setSuggestOpen(false);
    onApply({ ...filters, q });
  }

  return (
    <div className="field w-full min-w-0" ref={boxRef}>
      <label htmlFor="center-search-q">جستجو در همه ستون‌ها</label>
      <form
        className="flex gap-1 items-stretch"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="relative flex-1 min-w-0">
          <input
            id="center-search-q"
            value={value}
            disabled={disabled}
            placeholder="عنوان، استان، شهر، شبا، شناسه ملی، حساب…"
            autoComplete="off"
            onChange={(e) => {
              const q = e.target.value;
              onChange(q);
              scheduleSuggest(q);
            }}
            onFocus={() => {
              if (suggestions.length) setSuggestOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") setSuggestOpen(false);
            }}
          />
          {suggestOpen && suggestions.length > 0 ? (
            <ul
              className="absolute z-30 mt-1 max-h-64 w-full overflow-auto rounded-lg border border-[var(--line)] bg-white shadow-lg text-xs"
              role="listbox"
            >
              {suggestions.map((s) => (
                <li key={s.CenterId}>
                  <button
                    type="button"
                    className="w-full text-right px-3 py-2 hover:bg-[var(--paper)] border-b border-[var(--line)] last:border-0"
                    onClick={() => {
                      const q = s.CenterTitle || String(s.CenterId);
                      onChange(q);
                      setSuggestOpen(false);
                      onApply({ ...filters, q });
                    }}
                  >
                    <div className="font-medium">{s.CenterTitle}</div>
                    <div className="text-[10px] text-[var(--ink-soft)] mt-0.5">
                      {[
                        s.ProvinceTitle,
                        s.CityTitle,
                        s.IBN,
                        s.NationalId,
                        s.Account,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        <button
          type="submit"
          className="btn btn-primary px-3"
          disabled={disabled}
          title="جستجو"
          aria-label="جستجو"
        >
          <SearchIcon />
        </button>
      </form>
    </div>
  );
}
