"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import {
  CENTER_FIELD_TITLES_FA,
  type CenterChangeKind,
  type CenterChangeRow,
  type CenterSnapshotMeta,
} from "@/lib/reports/center-changes-shared";

const KIND_FA: Record<CenterChangeKind, string> = {
  added: "افزوده",
  deleted: "حذف‌شده",
  updated: "ویرایش‌شده",
};

const KIND_CLASS: Record<CenterChangeKind, string> = {
  added: "bg-[#e7f6ee] text-[var(--ok)]",
  deleted: "bg-[#fde6e9] text-[var(--bad)]",
  updated: "bg-[#fff1db] text-[var(--warn)]",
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

export function CenterChangesReportPanel() {
  const [kind, setKind] = useState<CenterChangeKind | "all">("all");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [snapshotId, setSnapshotId] = useState<number | null>(null);
  const [snapshots, setSnapshots] = useState<CenterSnapshotMeta[]>([]);
  const [baseline, setBaseline] = useState<CenterSnapshotMeta | null>(null);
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
  const [saving, setSaving] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const load = useCallback(
    async (opts?: {
      page?: number;
      kind?: CenterChangeKind | "all";
      q?: string;
      snapshotId?: number | null;
    }) => {
      setLoading(true);
      setError(null);
      const ac = new AbortController();
      const timer = window.setTimeout(() => ac.abort(), 90_000);
      try {
        const params = new URLSearchParams({
          action: "diff",
          page: String(opts?.page ?? page),
          pageSize: "30",
          kind: opts?.kind ?? kind,
        });
        const query = opts?.q ?? q;
        if (query.trim()) params.set("q", query.trim());
        const snap = opts?.snapshotId !== undefined ? opts.snapshotId : snapshotId;
        if (snap) params.set("snapshotId", String(snap));

        const res = await fetch(`/api/reports/center-changes?${params}`, {
          signal: ac.signal,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          setError(data.message || "بارگذاری گزارش ناموفق");
          setRows([]);
          return;
        }
        setRows((data.rows || []) as CenterChangeRow[]);
        setBaseline((data.baseline as CenterSnapshotMeta) || null);
        setSummaries(
          data.summaries || { added: 0, deleted: 0, updated: 0, total: 0 },
        );
        setPage(Number(data.page || 1));
        setTotal(Number(data.total || 0));
        setTotalPages(Number(data.totalPages || 1));
        setDbLabel(String(data.dbLabel || data.db || ""));
        setMessage(data.message || null);
        if (data.baseline?.id && snapshotId == null) {
          setSnapshotId(Number(data.baseline.id));
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          setError("زمان انتظار تمام شد");
        } else {
          setError("خطای شبکه");
        }
      } finally {
        window.clearTimeout(timer);
        setLoading(false);
      }
    },
    [kind, page, q, snapshotId],
  );

  const loadSnapshots = useCallback(async () => {
    try {
      const res = await fetch(
        "/api/reports/center-changes?action=snapshots",
      );
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        setSnapshots((data.snapshots || []) as CenterSnapshotMeta[]);
      }
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    void loadSnapshots();
    void load({ page: 1 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function saveBaseline() {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/reports/center-changes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note: "baseline from reports UI" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setError(data.message || "ذخیره تصویر پایه ناموفق");
        return;
      }
      const snap = data.snapshot as CenterSnapshotMeta;
      setSnapshotId(snap.id);
      await loadSnapshots();
      await load({ page: 1, snapshotId: snap.id });
    } catch {
      setError("خطای شبکه هنگام ذخیره");
    } finally {
      setSaving(false);
    }
  }

  function toggleExpand(key: string) {
    setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  return (
    <div className="space-y-4">
      <div className="panel p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">تغییرات مراکز</h2>
            <p className="text-sm text-[var(--ink-soft)] leading-7 mt-1 max-w-3xl">
              مقایسه وضعیت فعلی <span dir="ltr">dbo.Center</span> روی دیتابیس
              فعال با تصویر پایه ذخیره‌شده در دیتابیس برنامه{" "}
              <span dir="ltr">PayDiskPanel</span>. فیلدهای تغییرکرده هایلایت
              می‌شوند.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            disabled={saving || loading}
            onClick={() => void saveBaseline()}
          >
            {saving ? <LoadingSpinner size="sm" inline /> : null}
            ذخیره تصویر پایه
          </button>
        </div>

        <div className="flex flex-wrap gap-3 text-xs text-[var(--ink-soft)]">
          {dbLabel ? <span>دیتابیس فعال: {dbLabel}</span> : null}
          {baseline ? (
            <span>
              پایه #{baseline.id} · {formatWhen(baseline.takenAt)} ·{" "}
              {baseline.rowCount.toLocaleString("fa-IR")} مرکز
              {baseline.sourceHost
                ? ` · ${baseline.sourceHost}/${baseline.sourceDatabase}`
                : ""}
            </span>
          ) : (
            <span className="text-[var(--warn)]">تصویر پایه موجود نیست</span>
          )}
        </div>

        <div className="flex flex-wrap gap-2 items-end">
          <div className="field min-w-[10rem]">
            <label htmlFor="cc-kind">نوع تغییر</label>
            <select
              id="cc-kind"
              value={kind}
              onChange={(e) => {
                const v = e.target.value as CenterChangeKind | "all";
                setKind(v);
                setPage(1);
                void load({ page: 1, kind: v });
              }}
            >
              <option value="all">همه</option>
              <option value="added">افزوده</option>
              <option value="deleted">حذف‌شده</option>
              <option value="updated">ویرایش‌شده</option>
            </select>
          </div>
          {snapshots.length > 0 ? (
            <div className="field min-w-[14rem] flex-1">
              <label htmlFor="cc-snap">تصویر پایه</label>
              <select
                id="cc-snap"
                value={snapshotId ?? baseline?.id ?? ""}
                onChange={(e) => {
                  const id = Number(e.target.value);
                  setSnapshotId(id);
                  setPage(1);
                  void load({ page: 1, snapshotId: id });
                }}
              >
                {snapshots.map((s) => (
                  <option key={s.id} value={s.id}>
                    #{s.id} — {formatWhen(s.takenAt)} ({s.rowCount})
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          <div className="field min-w-[12rem] flex-1">
            <label htmlFor="cc-q">جستجو</label>
            <input
              id="cc-q"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  setPage(1);
                  void load({ page: 1, q });
                }
              }}
              placeholder="عنوان، شناسه، فیلد…"
            />
          </div>
          <button
            type="button"
            className="btn btn-ghost"
            disabled={loading}
            onClick={() => {
              setPage(1);
              void load({ page: 1 });
            }}
          >
            {loading ? <LoadingSpinner size="sm" inline /> : null}
            مقایسه
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {(
            [
              ["added", summaries.added],
              ["deleted", summaries.deleted],
              ["updated", summaries.updated],
            ] as const
          ).map(([k, n]) => (
            <button
              key={k}
              type="button"
              className={`rounded-lg px-3 py-1.5 text-xs font-medium ${KIND_CLASS[k]} ${
                kind === k ? "ring-2 ring-[var(--brand)]" : ""
              }`}
              onClick={() => {
                const next = kind === k ? "all" : k;
                setKind(next);
                setPage(1);
                void load({ page: 1, kind: next });
              }}
            >
              {KIND_FA[k]}: {n.toLocaleString("fa-IR")}
            </button>
          ))}
          <span className="text-xs text-[var(--ink-soft)] self-center px-1">
            جمع تغییرات: {summaries.total.toLocaleString("fa-IR")}
          </span>
        </div>

        {error ? (
          <div className="rounded-xl bg-[#fde6e9] text-[var(--bad)] px-3 py-2 text-xs">
            {error}
          </div>
        ) : null}
        {message && !error ? (
          <p className="text-xs text-[var(--ink-soft)]">{message}</p>
        ) : null}
      </div>

      <div className="panel overflow-hidden">
        {loading ? (
          <div className="px-4 py-8 flex justify-center">
            <LoadingSpinner label="در حال مقایسه مراکز…" size="md" />
          </div>
        ) : (
          <div className="requests-table overflow-x-auto">
            <table className="data">
              <thead>
                <tr>
                  <th>نوع</th>
                  <th>شناسه</th>
                  <th>عنوان</th>
                  <th>فیلدهای تغییرکرده</th>
                  <th>جزئیات</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="text-center py-8 text-[var(--ink-soft)]">
                      {baseline
                        ? "ردیفی با این فیلتر نیست"
                        : "ابتدا تصویر پایه را ذخیره کنید"}
                    </td>
                  </tr>
                ) : (
                  rows.map((row) => {
                    const key = `${row.kind}-${row.CenterId}`;
                    const open = !!expanded[key];
                    return (
                      <Fragment key={key}>
                        <tr>
                          <td>
                            <span
                              className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-medium ${KIND_CLASS[row.kind]}`}
                            >
                              {KIND_FA[row.kind]}
                            </span>
                          </td>
                          <td dir="ltr">{row.CenterId}</td>
                          <td>{row.CenterTitle}</td>
                          <td>
                            {row.kind === "updated" ? (
                              <div className="flex flex-wrap gap-1">
                                {row.changedFields.map((f) => (
                                  <span
                                    key={f}
                                    className="rounded px-1.5 py-0.5 text-[11px] bg-[#fff3bf] text-[#7a5b00] border border-[#f0d78c]"
                                    title={f}
                                  >
                                    {fieldTitle(f)}
                                  </span>
                                ))}
                              </div>
                            ) : row.kind === "added" ? (
                              <span className="text-[11px] text-[var(--ok)]">
                                مرکز جدید
                              </span>
                            ) : (
                              <span className="text-[11px] text-[var(--bad)]">
                                در دیتابیس فعال نیست
                              </span>
                            )}
                          </td>
                          <td>
                            <button
                              type="button"
                              className="btn btn-ghost text-xs py-1 px-2"
                              onClick={() => toggleExpand(key)}
                            >
                              {open ? "بستن" : "نمایش"}
                            </button>
                          </td>
                        </tr>
                        {open ? (
                          <tr className="bg-[var(--paper)]">
                            <td colSpan={5} className="!py-3">
                              {row.kind === "updated" ? (
                                <div className="space-y-1.5 text-xs">
                                  {row.changes.map((c) => (
                                    <div
                                      key={c.field}
                                      className="grid grid-cols-1 sm:grid-cols-[10rem_1fr_1fr] gap-2 items-start border border-[#f0d78c] rounded-lg bg-[#fffbf0] px-3 py-2"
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
                                    row.kind === "deleted"
                                      ? row.previous
                                      : row.current,
                                    null,
                                    2,
                                  )}
                                </pre>
                              )}
                            </td>
                          </tr>
                        ) : null}
                      </Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}

        {totalPages > 1 ? (
          <div className="flex items-center justify-between gap-2 px-3 py-2 border-t border-[var(--line)] text-xs">
            <span>
              صفحه {page.toLocaleString("fa-IR")} از{" "}
              {totalPages.toLocaleString("fa-IR")} ·{" "}
              {total.toLocaleString("fa-IR")} ردیف
            </span>
            <div className="flex gap-1">
              <button
                type="button"
                className="btn btn-ghost py-1 px-2"
                disabled={loading || page <= 1}
                onClick={() => {
                  const p = page - 1;
                  setPage(p);
                  void load({ page: p });
                }}
              >
                قبلی
              </button>
              <button
                type="button"
                className="btn btn-ghost py-1 px-2"
                disabled={loading || page >= totalPages}
                onClick={() => {
                  const p = page + 1;
                  setPage(p);
                  void load({ page: p });
                }}
              >
                بعدی
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
