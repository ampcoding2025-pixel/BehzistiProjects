"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { FaDataTable } from "@/components/FaDataTable";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { MostamariPayFilterBar } from "@/components/MostamariPayFilterBar";
import { useIsAdmin } from "@/lib/auth/use-is-admin";
import { MOSTAMARI_OPS_LIST_COL_FA } from "@/lib/mostamari/ops-list-cols";
import {
  EMPTY_MOSTAMARI_PAY_FILTERS,
  mostamariPayFiltersToParams,
  type MostamariPayListFilters,
} from "@/lib/mostamari/pay-list-filters";

type ListRow = Record<string, unknown> & {
  PersonId?: unknown;
  AccountNumber?: unknown;
  NIDMadadjo?: unknown;
  FirstName?: unknown;
  LastName?: unknown;
  Money?: unknown;
  madadjotype?: unknown;
  payStatus?: "pay" | "hold";
};

function rowKey(row: ListRow) {
  return `${Number(row.PersonId) || 0}|${String(row.AccountNumber || "").trim()}`;
}

function scopeLabelFa(scope: MostamariPayListFilters["payScope"]) {
  if (scope === "pay") return "فقط پرداختی";
  if (scope === "hold") return "فقط برگشتی";
  return "همه";
}

export function MostamariPayFilterPanel({
  trId,
  disabled,
}: {
  trId: number;
  disabled?: boolean;
}) {
  const isAdmin = useIsAdmin();
  const [filters, setFilters] = useState<MostamariPayListFilters>(
    EMPTY_MOSTAMARI_PAY_FILTERS,
  );
  const [applied, setApplied] = useState<MostamariPayListFilters>(
    EMPTY_MOSTAMARI_PAY_FILTERS,
  );
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [rows, setRows] = useState<ListRow[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [holdCount, setHoldCount] = useState(0);
  const [dbLabel, setDbLabel] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [reason, setReason] = useState("عدم پرداخت — بررسی بعدی");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [hasLoaded, setHasLoaded] = useState(false);

  const columns = useMemo(
    () => [
      "_sel",
      "payStatus",
      "NIDMadadjo",
      "FirstName",
      "LastName",
      "AccountNumber",
      "Money",
      "ProvinceTitle",
      "PersonId",
    ],
    [],
  );

  const load = useCallback(
    async (opts?: {
      page?: number;
      pageSize?: number;
      filters?: MostamariPayListFilters;
    }) => {
      if (!trId) return;
      const p = opts?.page ?? page;
      const ps = opts?.pageSize ?? pageSize;
      const f = opts?.filters ?? applied;
      setLoading(true);
      setError(null);
      const ac = new AbortController();
      const timer = window.setTimeout(() => ac.abort(), 20000);
      try {
        const params = mostamariPayFiltersToParams(f, {
          action: "list",
          trId: String(trId),
          page: String(p),
          pageSize: String(ps),
        });
        const res = await fetch(`/api/wizard/mostamari?${params}`, {
          signal: ac.signal,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          setError(data.message || "بارگذاری لیست ناموفق");
          return;
        }
        setRows((data.rows || []) as ListRow[]);
        setTotal(Number(data.total || 0));
        setTotalPages(Number(data.totalPages || 1));
        setPage(Number(data.page || p));
        setHoldCount(Number(data.holdCount || 0));
        if (data.dbLabel) setDbLabel(String(data.dbLabel));
        setSelected(new Set());
        setHasLoaded(true);
        if (data.message) setMsg(String(data.message));
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          setError("بارگذاری لیست بیش از حد طول کشید — دوباره تلاش کنید");
        } else {
          setError("خطای شبکه");
        }
      } finally {
        window.clearTimeout(timer);
        setLoading(false);
      }
    },
    [trId, page, pageSize, applied],
  );

  useEffect(() => {
    setRows([]);
    setTotal(0);
    setTotalPages(1);
    setHoldCount(0);
    setError(null);
    setMsg(null);
    setHasLoaded(false);
    setFilters(EMPTY_MOSTAMARI_PAY_FILTERS);
    setApplied(EMPTY_MOSTAMARI_PAY_FILTERS);
    setPage(1);
  }, [trId]);

  function applyFilters(next?: MostamariPayListFilters) {
    const f = next || filters;
    setFilters(f);
    setApplied(f);
    setPage(1);
    void load({ page: 1, filters: f });
  }

  async function postHold(action: "hold-add" | "hold-release") {
    const keys = [...selected];
    if (!keys.length) {
      setError("حداقل یک ردیف را انتخاب کنید");
      return;
    }
    const selectedRows = rows.filter((r) => selected.has(rowKey(r)));
    setBusy(true);
    setError(null);
    setMsg(null);
    try {
      const body =
        action === "hold-add"
          ? {
              action,
              trId,
              reason,
              rows: selectedRows.map((r) => ({
                personId: Number(r.PersonId),
                accountNumber: String(r.AccountNumber || ""),
                supplyLocationId:
                  r.madadjotype == null ? null : Number(r.madadjotype),
                nid: r.NIDMadadjo == null ? null : String(r.NIDMadadjo),
                firstName: r.FirstName == null ? null : String(r.FirstName),
                lastName: r.LastName == null ? null : String(r.LastName),
                money: r.Money == null ? null : Number(r.Money),
              })),
            }
          : {
              action,
              trId,
              keys: keys.map((k) => {
                const bar = k.indexOf("|");
                return {
                  personId: Number(bar >= 0 ? k.slice(0, bar) : k),
                  accountNumber: bar >= 0 ? k.slice(bar + 1) : "",
                };
              }),
            };
      const res = await fetch("/api/wizard/mostamari", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setError(data.message || "عملیات ناموفق");
        return;
      }
      setMsg(data.message || "انجام شد");
      await load();
    } catch {
      setError("خطای شبکه");
    } finally {
      setBusy(false);
    }
  }

  const allSelected =
    rows.length > 0 && rows.every((r) => selected.has(rowKey(r)));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-[family-name:var(--font-display)] text-lg">
            فیلتر پرداخت / برگشتی
          </h3>
          <p className="text-sm text-[var(--ink-soft)] leading-6 mt-1 max-w-2xl">
            افرادی که نباید در دیسکت بانک این دوره پرداخت شوند را انتخاب و به
            «برگشتی» منتقل کنید. دیسکت بانک آن‌ها را شامل نمی‌شود.
          </p>
        </div>
        <div className="text-sm rounded-lg bg-white border border-[var(--line)] px-3 py-2">
          برگشتی فعال:{" "}
          <strong>{holdCount.toLocaleString("fa-IR")}</strong>
        </div>
      </div>

      <div className="txn-layout">
        <aside className="txn-layout__filters panel p-3 space-y-2">
          <div className="text-sm font-semibold">فیلترها</div>
          {isAdmin ? (
            <div className="text-[11px] text-[var(--ink-soft)] leading-5">
              {dbLabel || "…"} · {scopeLabelFa(applied.payScope)}
            </div>
          ) : null}
          <MostamariPayFilterBar
            value={filters}
            onChange={setFilters}
            onApply={applyFilters}
            disabled={disabled || loading}
          />
          {error ? (
            <div className="rounded-xl bg-[#fde6e9] text-[var(--bad)] px-3 py-2 text-xs">
              {error}
            </div>
          ) : null}
        </aside>

        <div className="txn-layout__table panel overflow-hidden">
          <div className="p-3 border-b border-[var(--line)] space-y-3">
            <div className="field max-w-xl">
              <label htmlFor="mst-hold-reason">علت عدم پرداخت</label>
              <input
                id="mst-hold-reason"
                value={reason}
                disabled={disabled || busy}
                onChange={(e) => setReason(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="btn btn-primary"
                disabled={disabled || busy || selected.size === 0}
                onClick={() => void postHold("hold-add")}
              >
                {busy ? <LoadingSpinner size="sm" inline /> : null}
                عدم پرداخت — ثبت برگشتی ({selected.size.toLocaleString("fa-IR")})
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={disabled || busy || selected.size === 0}
                onClick={() => void postHold("hold-release")}
              >
                بازگردانی به پرداخت
              </button>
              <a
                className="btn btn-ghost"
                href="/mostamari/returns"
                target="_blank"
                rel="noreferrer"
              >
                صفحه برگشتی‌ها
              </a>
            </div>
            {msg ? (
              <p className="text-sm text-[var(--brand)]">{msg}</p>
            ) : null}
          </div>

          <div className="p-3 sm:p-4 space-y-3">
            <FaDataTable
              columns={columns}
              columnTitles={{
                ...MOSTAMARI_OPS_LIST_COL_FA,
                _sel: "انتخاب",
                payStatus: "وضعیت",
              }}
              rows={rows}
              empty={
                hasLoaded
                  ? "ردیفی با این فیلتر نیست"
                  : "برای دیدن لیست، «اعمال فیلتر» را بزنید"
              }
              page={page}
              totalPages={totalPages}
              total={total}
              loading={loading}
              rowKey={(r) => rowKey(r as ListRow)}
              onPageChange={(p) => {
                setPage(p);
                void load({ page: p });
              }}
              renderCell={(col, row) => {
                const r = row as ListRow;
                if (col === "_sel") {
                  const k = rowKey(r);
                  return (
                    <input
                      type="checkbox"
                      checked={selected.has(k)}
                      disabled={disabled || busy}
                      onChange={(e) => {
                        setSelected((prev) => {
                          const next = new Set(prev);
                          if (e.target.checked) next.add(k);
                          else next.delete(k);
                          return next;
                        });
                      }}
                      aria-label="انتخاب ردیف"
                    />
                  );
                }
                if (col === "payStatus") {
                  const held = r.payStatus === "hold";
                  return (
                    <span
                      className={
                        held
                          ? "text-[#a15c00] font-semibold"
                          : "text-[var(--brand)] font-semibold"
                      }
                    >
                      {held ? "برگشتی" : "پرداخت"}
                    </span>
                  );
                }
                return undefined;
              }}
            />

            <div className="flex flex-wrap items-center gap-3 text-sm">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={allSelected}
                  disabled={disabled || loading || rows.length === 0}
                  onChange={(e) => {
                    if (e.target.checked) {
                      setSelected(new Set(rows.map(rowKey)));
                    } else {
                      setSelected(new Set());
                    }
                  }}
                />
                انتخاب همهٔ این صفحه
              </label>
              <label className="flex items-center gap-2 ms-auto">
                <span>تعداد در صفحه</span>
                <select
                  className="btn btn-ghost"
                  value={pageSize}
                  disabled={loading}
                  onChange={(e) => {
                    const n = Number(e.target.value) || 20;
                    setPageSize(n);
                    setPage(1);
                    if (hasLoaded) void load({ page: 1, pageSize: n });
                  }}
                >
                  {[10, 20, 50, 100].map((n) => (
                    <option key={n} value={n}>
                      {n.toLocaleString("fa-IR")}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
