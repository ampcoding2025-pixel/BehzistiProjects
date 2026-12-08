"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CenterFilterBar,
  type CenterChangeKindFilter,
} from "@/components/CenterFilterBar";
import { CenterSearchBox } from "@/components/CenterSearchBox";
import { FaDataTable } from "@/components/FaDataTable";
import {
  CENTER_CHANGES_PAGE_SIZE,
  CENTER_FIELD_TITLES_FA,
  pickBaselineSnapshotForSince,
  type CenterChangeKind,
  type CenterChangeRow,
  type CenterSnapshotMeta,
} from "@/lib/reports/center-changes-shared";
import {
  DEFAULT_CENTER_FILTERS,
  centerFiltersToParams,
  todayIsoYmd,
  type CenterListFilters,
} from "@/lib/reports/center-filters";

const KIND_FA: Record<CenterChangeKind, string> = {
  added: "افزوده",
  deleted: "حذف‌شده",
  updated: "ویرایش‌شده",
  unchanged: "بدون تغییر",
};

const KIND_CLASS: Record<CenterChangeKind, string> = {
  added: "bg-[#e7f6ee] text-[var(--ok)]",
  deleted: "bg-[#fde6e9] text-[var(--bad)]",
  updated: "bg-[#fff1db] text-[var(--warn)]",
  unchanged: "bg-[#f0f2f5] text-[var(--ink-soft)]",
};

function fieldTitle(f: string) {
  return CENTER_FIELD_TITLES_FA[f] || f;
}

function formatWhen(iso: string | null | undefined) {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("fa-IR");
  } catch {
    return iso;
  }
}

function versionLabel(s: CenterSnapshotMeta) {
  return `نسخه ${s.version} — ${formatWhen(s.takenAt)} (${s.rowCount.toLocaleString("fa-IR")} مرکز)`;
}

function cell(v: unknown) {
  if (v == null || v === "") return "—";
  return String(v);
}

export function CenterChangesReportPanel() {
  const [compare, setCompare] = useState(true);
  const [kind, setKind] = useState<CenterChangeKind | "all">("all");
  const [filters, setFilters] = useState<CenterListFilters>({
    ...DEFAULT_CENTER_FILTERS,
    changedSince: todayIsoYmd(),
  });
  const [appliedFilters, setAppliedFilters] = useState<CenterListFilters>({
    ...DEFAULT_CENTER_FILTERS,
    changedSince: todayIsoYmd(),
  });
  const [page, setPage] = useState(1);
  const [fromId, setFromId] = useState<number | null>(null);
  const [toId, setToId] = useState<number | "live">("live");
  const [versions, setVersions] = useState<CenterSnapshotMeta[]>([]);
  const [fromLabel, setFromLabel] = useState("");
  const [toLabel, setToLabel] = useState("");
  const [rows, setRows] = useState<CenterChangeRow[]>([]);
  const [summaries, setSummaries] = useState({
    added: 0,
    deleted: 0,
    updated: 0,
    total: 0,
  });
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [dbLabel, setDbLabel] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<CenterChangeRow | null>(null);

  const changeKindFilter: CenterChangeKindFilter = !compare
    ? ""
    : kind === "unchanged"
      ? "all"
      : kind;

  const resolveBaseline = useCallback(
    (list: CenterSnapshotMeta[], sinceYmd: string) => {
      const hit = pickBaselineSnapshotForSince(list, sinceYmd);
      return hit?.id ?? list[0]?.id ?? null;
    },
    [],
  );

  const load = useCallback(
    async (opts?: {
      page?: number;
      kind?: CenterChangeKind | "all";
      filters?: CenterListFilters;
      fromId?: number | null;
      toId?: number | "live";
      compare?: boolean;
      versions?: CenterSnapshotMeta[];
    }) => {
      setLoading(true);
      setError(null);
      const ac = new AbortController();
      const timer = window.setTimeout(() => ac.abort(), 60_000);
      try {
        const doCompare = opts?.compare ?? compare;
        const f = opts?.filters ?? appliedFilters;
        const params = new URLSearchParams({
          // browse = ops DB only (fast); diff = version compare
          action: doCompare ? "diff" : "browse",
          page: String(opts?.page ?? page),
          pageSize: String(CENTER_CHANGES_PAGE_SIZE),
        });
        if (!doCompare) {
          for (const [k, v] of Object.entries(centerFiltersToParams(f))) {
            if (k === "changedSince") continue;
            params.set(k, v);
          }
        }

        if (doCompare) {
          params.set("kind", opts?.kind ?? kind);
          params.set("compare", "1");
          const from = opts?.fromId !== undefined ? opts.fromId : fromId;
          const to = opts?.toId !== undefined ? opts.toId : toId;
          if (from != null) params.set("fromId", String(from));
          params.set("toId", to === "live" ? "live" : String(to));
          if (f.changedSince) params.set("since", f.changedSince);
          if (f.q.trim()) params.set("q", f.q.trim());
        }

        const res = await fetch(`/api/reports/center-changes?${params}`, {
          signal: ac.signal,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          setError(data.message || "بارگذاری گزارش ناموفق");
          setRows([]);
          return;
        }
        const nextRows = (data.rows || []) as CenterChangeRow[];
        setRows(nextRows);
        setFromLabel(String(data.fromLabel || ""));
        setToLabel(String(data.toLabel || ""));
        if (doCompare && Array.isArray(data.versions) && data.versions.length) {
          setVersions(data.versions as CenterSnapshotMeta[]);
        }
        setSummaries(
          data.summaries || { added: 0, deleted: 0, updated: 0, total: 0 },
        );
        setPage(Number(data.page || 1));
        setTotal(Number(data.total || 0));
        setTotalPages(Number(data.totalPages || 1));
        setDbLabel(String(data.dbLabel || data.db || ""));
        setMessage(data.message || null);

        if (doCompare && data.from?.id) {
          const from = opts?.fromId !== undefined ? opts.fromId : fromId;
          if (from == null) setFromId(Number(data.from.id));
        }
        setSelected((prev) => {
          if (!prev) return null;
          return (
            nextRows.find((r) => r.CenterId === prev.CenterId) || null
          );
        });
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          setError("زمان انتظار تمام شد — صفحه را دوباره بارگذاری کنید");
        } else {
          setError("خطای شبکه");
        }
      } finally {
        window.clearTimeout(timer);
        setLoading(false);
      }
    },
    [kind, page, appliedFilters, fromId, toId, compare],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const f = {
        ...DEFAULT_CENTER_FILTERS,
        changedSince: todayIsoYmd(),
      };
      setFilters(f);
      setAppliedFilters(f);
      let list: CenterSnapshotMeta[] = [];
      try {
        const res = await fetch(
          "/api/reports/center-changes?action=versions",
        );
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok && Array.isArray(data.versions)) {
          list = data.versions as CenterSnapshotMeta[];
          if (!cancelled) setVersions(list);
        }
      } catch {
        /* ignore */
      }
      if (cancelled) return;
      if (f.changedSince && list.length) {
        const baseline = resolveBaseline(list, f.changedSince);
        setCompare(true);
        setKind("all");
        setFromId(baseline);
        void load({
          page: 1,
          compare: true,
          fromId: baseline,
          kind: "all",
          filters: f,
        });
        return;
      }
      setCompare(false);
      void load({ page: 1, compare: false, filters: f });
      if (f.changedSince && !list.length) {
        setError("نسخه‌ای برای مقایسه موجود نیست — ابتدا یک نسخه ثبت کنید");
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function applyChangeKind(next: CenterChangeKindFilter) {
    setError(null);
    if (!next) {
      setCompare(false);
      setKind("all");
      setFromId(null);
      setPage(1);
      void load({
        page: 1,
        compare: false,
        fromId: null,
        kind: "all",
        filters: appliedFilters,
      });
      return;
    }

    const since =
      filters.changedSince || appliedFilters.changedSince || todayIsoYmd();
    const baseline =
      resolveBaseline(versions, since) ?? fromId ?? versions[0]?.id ?? null;
    if (!baseline) {
      setError("نسخه‌ای برای مقایسه موجود نیست");
      return;
    }

    const nextKind: CenterChangeKind | "all" =
      next === "all" ? "all" : next;
    setCompare(true);
    setKind(nextKind);
    setFromId(baseline);
    if (!filters.changedSince) {
      const withDate = { ...filters, changedSince: since };
      setFilters(withDate);
      setAppliedFilters(withDate);
    }
    setPage(1);
    void load({
      page: 1,
      compare: true,
      fromId: baseline,
      toId,
      kind: nextKind,
      filters: { ...filters, changedSince: since },
    });
  }

  function applyFilters(next?: CenterListFilters) {
    const f = next || filters;
    setFilters(f);
    setAppliedFilters(f);
    setPage(1);
    setError(null);

    if (f.changedSince) {
      const baseline = resolveBaseline(versions, f.changedSince);
      if (!baseline) {
        setCompare(false);
        setFromId(null);
        setError("نسخه‌ای برای مقایسه موجود نیست");
        void load({ page: 1, compare: false, filters: f });
        return;
      }
      const nextKind = compare && changeKindFilter ? kind : "all";
      setCompare(true);
      setKind(nextKind);
      setFromId(baseline);
      void load({
        page: 1,
        compare: true,
        fromId: baseline,
        kind: nextKind,
        filters: f,
      });
      return;
    }

    setCompare(false);
    setFromId(null);
    void load({ page: 1, compare: false, filters: f });
  }

  const tableRows = useMemo(
    () =>
      rows.map((r) => {
        const en = r.current?.IsEnabled ?? r.previous?.IsEnabled;
        const enabledLabel =
          en === "1" || en === 1 || en === true || en === "true"
            ? "فعال"
            : en === "0" || en === 0 || en === false || en === "false"
              ? "غیرفعال"
              : cell(en);
        return {
          CenterId: r.CenterId,
          CenterTitle: r.CenterTitle,
          kind: r.kind,
          changedFields: r.changedFields.map(fieldTitle).join("، ") || "—",
          IBN: cell(r.current?.IBN ?? r.previous?.IBN),
          NationalId: cell(r.current?.NationalId ?? r.previous?.NationalId),
          Account: cell(r.current?.Account ?? r.previous?.Account),
          Tel: cell(r.current?.Tel ?? r.previous?.Tel),
          IsEnabled: enabledLabel,
          ProvinceTitle: cell(
            r.current?.ProvinceTitle ?? r.previous?.ProvinceTitle,
          ),
          CityTitle: cell(r.current?.CityTitle ?? r.previous?.CityTitle),
          _raw: r,
        };
      }),
    [rows],
  );

  const columns = compare
    ? [
        "kind",
        "CenterId",
        "CenterTitle",
        "ProvinceTitle",
        "IBN",
        "IsEnabled",
        "changedFields",
      ]
    : [
        "CenterId",
        "CenterTitle",
        "ProvinceTitle",
        "CityTitle",
        "IBN",
        "NationalId",
        "Account",
        "IsEnabled",
      ];

  return (
    <div className="space-y-4">
      <div className="panel p-4 space-y-3">
        <CenterSearchBox
          value={filters.q}
          filters={filters}
          disabled={loading}
          onChange={(q) => setFilters((prev) => ({ ...prev, q }))}
          onApply={applyFilters}
        />

        <div className="flex flex-wrap gap-3 text-xs text-[var(--ink-soft)]">
          {dbLabel ? <span>دیتابیس فعال: {dbLabel}</span> : null}
          {compare && (fromLabel || toLabel) ? (
            <span>
              مقایسه: <strong>{fromLabel || "—"}</strong>
              {" → "}
              <strong>{toLabel || "—"}</strong>
            </span>
          ) : null}
          {compare ? (
            <span>
              افزوده {summaries.added.toLocaleString("fa-IR")} · ویرایش{" "}
              {summaries.updated.toLocaleString("fa-IR")} · حذف{" "}
              {summaries.deleted.toLocaleString("fa-IR")}
            </span>
          ) : null}
        </div>

        {compare ? (
          <div className="flex flex-wrap gap-2 items-end">
            <div className="field min-w-[14rem] flex-1">
              <label htmlFor="cc-from">از نسخه (پایه)</label>
              <select
                id="cc-from"
                value={fromId ?? ""}
                onChange={(e) => {
                  const id = Number(e.target.value);
                  setFromId(id);
                  setPage(1);
                  void load({ page: 1, fromId: id, compare: true });
                }}
                disabled={!versions.length}
              >
                {!versions.length ? (
                  <option value="">نسخه‌ای نیست</option>
                ) : (
                  versions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {versionLabel(s)}
                    </option>
                  ))
                )}
              </select>
            </div>
            <div className="field min-w-[14rem] flex-1">
              <label htmlFor="cc-to">تا نسخه / وضعیت فعلی</label>
              <select
                id="cc-to"
                value={toId === "live" ? "live" : String(toId)}
                onChange={(e) => {
                  const v = e.target.value;
                  const next: number | "live" =
                    v === "live" ? "live" : Number(v);
                  setToId(next);
                  setPage(1);
                  void load({ page: 1, toId: next, compare: true });
                }}
              >
                <option value="live">وضعیت فعلی (زنده)</option>
                {versions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {versionLabel(s)}
                  </option>
                ))}
              </select>
            </div>
          </div>
        ) : null}

        {error ? (
          <div className="rounded-xl bg-[#fde6e9] text-[var(--bad)] px-3 py-2 text-xs">
            {error}
          </div>
        ) : null}
        {message && !error ? (
          <p className="text-xs text-[var(--ink-soft)]">{message}</p>
        ) : null}
      </div>

      <div className="txn-layout">
        <aside className="txn-layout__filters panel p-3 space-y-2">
          <div className="text-sm font-semibold">فیلتر مراکز</div>
          <div className="text-[11px] text-[var(--ink-soft)] leading-5">
            فیلتر سمت سرور روی dbo.Center
          </div>
          <CenterFilterBar
            value={filters}
            onChange={setFilters}
            onApply={applyFilters}
            changeKind={changeKindFilter}
            onChangeKind={applyChangeKind}
            disabled={loading}
          />
        </aside>

        <div className="txn-layout__table panel overflow-hidden">
          <div className="p-3 sm:p-4">
            <FaDataTable
              columns={columns}
              columnTitles={{
                kind: "وضعیت",
                CenterId: "شناسه",
                CenterTitle: "عنوان",
                ProvinceTitle: "استان",
                CityTitle: "شهر",
                IBN: "شبا",
                NationalId: "شناسه ملی",
                Account: "حساب",
                Tel: "تلفن",
                IsEnabled: "فعال",
                changedFields: "فیلدهای تغییرکرده",
              }}
              rows={tableRows}
              empty="مرکزی یافت نشد"
              loading={loading}
              page={page}
              totalPages={totalPages}
              total={total}
              onPageChange={(p) => {
                setPage(p);
                void load({ page: p });
              }}
              rowKey={(row) => Number(row.CenterId)}
              activeRowKey={selected ? selected.CenterId : null}
              onRowClick={(row) => {
                const raw = (row as { _raw?: CenterChangeRow })._raw;
                setSelected(raw || null);
              }}
              renderCell={(col, row) => {
                if (col === "kind") {
                  const k = String(row.kind) as CenterChangeKind;
                  return (
                    <span
                      className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-medium ${KIND_CLASS[k] || ""}`}
                    >
                      {KIND_FA[k] || k}
                    </span>
                  );
                }
                return undefined;
              }}
            />
          </div>
        </div>
      </div>

      {selected ? (
        <div className="panel p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">
              جزئیات مرکز {selected.CenterId} — {selected.CenterTitle}
            </h3>
            <button
              type="button"
              className="btn btn-ghost text-xs"
              onClick={() => setSelected(null)}
            >
              بستن
            </button>
          </div>
          {compare && selected.changes.length ? (
            <div className="space-y-1.5 text-xs">
              {selected.changes.map((c) => (
                <div
                  key={c.field}
                  className="grid grid-cols-1 sm:grid-cols-[10rem_1fr_1fr] gap-2 items-start rounded-lg px-3 py-2 border border-[#f0d78c] bg-[#fffbf0]"
                >
                  <div className="font-medium text-[var(--warn)]">
                    {fieldTitle(c.field)}
                    <div
                      className="text-[10px] text-[var(--ink-soft)] font-normal"
                      dir="ltr"
                    >
                      {c.field}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[var(--ink-soft)] mb-0.5">
                      قبل
                    </div>
                    <div className="break-all line-through opacity-70">
                      {c.oldValue ?? "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[var(--ink-soft)] mb-0.5">
                      بعد
                    </div>
                    <div className="break-all font-semibold bg-[#fff3bf] px-1 rounded">
                      {c.newValue ?? "—"}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <pre
              className="text-[11px] overflow-x-auto whitespace-pre-wrap break-all m-0 p-2 rounded-lg bg-white border border-[var(--line)]"
              dir="ltr"
            >
              {JSON.stringify(
                selected.current || selected.previous || {},
                null,
                2,
              )}
            </pre>
          )}
        </div>
      ) : null}
    </div>
  );
}
