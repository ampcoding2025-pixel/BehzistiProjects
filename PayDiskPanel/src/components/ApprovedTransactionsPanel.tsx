"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { FaDataTable } from "@/components/FaDataTable";
import { startUrlDownload } from "@/lib/browser-download";
import {
  LazyDashCell,
  LazyPayedRowsCell,
} from "@/components/LazyDashCell";
import { MostamariDisketteDownloadDialog } from "@/components/MostamariDisketteDownloadDialog";
import { YaraneDisketteDownloadDialog } from "@/components/YaraneDisketteDownloadDialog";
import {
  EMPTY_TXN_FILTERS,
  TxnFilterBar,
  TxnTableToolbar,
  txnFiltersToParams,
  type TxnFamilyFilter,
  type TxnFilterValues,
} from "@/components/TxnFilterBar";
import type { ArmaghanTxnListItem } from "@/lib/armaghan/inspect";
import { useIsAdmin } from "@/lib/auth/use-is-admin";
import { formatFaDate, formatTxnTitleFa } from "@/lib/format";
import { stepLabel } from "@/lib/wizard/step-actions";

function familyFromSearch(raw: string | null): TxnFamilyFilter {
  return raw === "mostamari" ? "mostamari" : "yarane";
}

function filtersForFamily(
  family: TxnFamilyFilter,
  status = "",
): TxnFilterValues {
  return {
    ...EMPTY_TXN_FILTERS,
    family,
    status,
    supplyLocationIds: family === "yarane" ? EMPTY_TXN_FILTERS.supplyLocationIds : [],
    mostamariTypeIds: family === "mostamari" ? EMPTY_TXN_FILTERS.mostamariTypeIds : [],
  };
}

function statusLabelFa(status: TxnFilterValues["status"], family: TxnFamilyFilter) {
  if (!status) return "همه";
  return stepLabel(family === "mostamari" ? "mostamari" : "yarane", status);
}

type MostamariDownloadProgress = {
  id: string;
  status: "preparing" | "streaming" | "complete" | "failed" | "cancelled";
  bytesProduced: number;
  estimatedBytes: number | null;
  rows: number | null;
  parts: number | null;
  trId: number;
  speedBps: number | null;
};

function formatBytesFa(bytes: number) {
  if (bytes < 1024) return `${Math.round(bytes).toLocaleString("fa-IR")} بایت`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} کیلوبایت`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} مگابایت`;
}

function MohebInquiryIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M12 3.5 2.8 19.5h18.4L12 3.5Z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path
        d="M12 9.5v5"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <circle cx="12" cy="17.2" r="1" fill="currentColor" />
    </svg>
  );
}

function DownloadDisketteIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M12 3v12"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M7 11l5 5 5-5"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M4 19h16"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function ApprovedTransactionsPanel() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isAdmin = useIsAdmin();
  const urlFamily = familyFromSearch(searchParams.get("family"));
  const [canDownloadDiskette, setCanDownloadDiskette] = useState(false);
  const [canDownloadDraft, setCanDownloadDraft] = useState(false);
  /** Same diskette prompt as the wizard stepper (mostamari or yarane). */
  const [disketteTrId, setDisketteTrId] = useState<number | null>(null);
  const [disketteMsg, setDisketteMsg] = useState<string | null>(null);
  const [mostamariProgress, setMostamariProgress] =
    useState<MostamariDownloadProgress | null>(null);
  const lastProgressSample = useRef<{
    id: string;
    bytesProduced: number;
    at: number;
  } | null>(null);
  const [assignedSteps, setAssignedSteps] = useState({ yarane: "", mostamari: "" });
  const [filters, setFilters] = useState<TxnFilterValues>(() =>
    filtersForFamily(urlFamily),
  );
  const [applied, setApplied] = useState<TxnFilterValues>(() =>
    filtersForFamily(urlFamily),
  );
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<ArmaghanTxnListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [db, setDb] = useState("");
  const [dbEpoch, setDbEpoch] = useState(0);
  const [payedCounts, setPayedCounts] = useState<Record<number, number>>({});
  const [payedLoading, setPayedLoading] = useState<Record<number, boolean>>({});
  /** undefined = not loaded yet; null = loaded empty; string = token/value */
  const [key3Map, setKey3Map] = useState<Record<number, string | null>>({});
  const [keysLoading, setKeysLoading] = useState<Record<number, boolean>>({});

  const progressId = mostamariProgress?.id ?? null;
  const progressIsActive =
    mostamariProgress?.status === "preparing" ||
    mostamariProgress?.status === "streaming";

  useEffect(() => {
    if (!progressId || !progressIsActive) return;
    let active = true;
    let inFlight = false;

    const pollProgress = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        let res: Response;
        try {
          res = await fetch(
            `/api/wizard/mostamari/export/progress?id=${encodeURIComponent(progressId)}`,
            { cache: "no-store" },
          );
        } catch {
          return;
        }
        if (!active || res.status === 404) return;
        if (!res.ok) {
          setMostamariProgress((current) =>
            current?.id === progressId
              ? { ...current, status: "failed" }
              : current,
          );
          return;
        }
        let data: {
          ok?: boolean;
          pending?: boolean;
          progress?: Omit<MostamariDownloadProgress, "id" | "speedBps">;
        };
        try {
          data = await res.json();
        } catch {
          setMostamariProgress((current) =>
            current?.id === progressId
              ? { ...current, status: "failed" }
              : current,
          );
          return;
        }
        if (!active) return;
        if (data.pending) return;
        if (!data.ok || !data.progress) {
          setMostamariProgress((current) =>
            current?.id === progressId
              ? { ...current, status: "failed" }
              : current,
          );
          return;
        }

        const nextProgress = data.progress;
        const now = Date.now();
        const previous = lastProgressSample.current;
        const speedBps =
          previous?.id === progressId && now > previous.at
            ? Math.max(
                0,
                ((nextProgress.bytesProduced - previous.bytesProduced) * 1000) /
                  (now - previous.at),
              )
            : null;
        lastProgressSample.current = {
          id: progressId,
          bytesProduced: nextProgress.bytesProduced,
          at: now,
        };
        setMostamariProgress({ ...nextProgress, id: progressId, speedBps });
      } catch {
        // Keep polling through transient network errors.
      } finally {
        inFlight = false;
      }
    };

    void pollProgress();
    const intervalId = window.setInterval(() => void pollProgress(), 1000);
    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [progressId, progressIsActive]);

  useEffect(() => {
    const bump = () => setDbEpoch((n) => n + 1);
    const onStorage = (e: StorageEvent) => {
      if (e.key === "paydisk-db-target") bump();
    };
    window.addEventListener("paydisk-db-changed", bump);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("paydisk-db-changed", bump);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/me")
      .then((r) => r.json())
      .then((d) => {
        if (cancelled || !d?.ok) return;
        setCanDownloadDiskette(d.access?.canDownloadDiskette !== false);
        setCanDownloadDraft(!!d.access?.canDownloadDraft);
        const yaraneStep = String(d.access?.assignedYaraneStep || "");
        const mostamariStep = String(d.access?.assignedMostamariStep || "");
        setAssignedSteps({ yarane: yaraneStep, mostamari: mostamariStep });
        const assigned = urlFamily === "mostamari" ? mostamariStep : yaraneStep;
        if (assigned) {
          setFilters((prev) => (prev.status ? prev : { ...prev, status: assigned }));
          setApplied((prev) => (prev.status ? prev : { ...prev, status: assigned }));
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  // Honor ?family=mostamari after finish redirect (and browser back/forward).
  useEffect(() => {
    const assigned =
      urlFamily === "mostamari" ? assignedSteps.mostamari : assignedSteps.yarane;
    setFilters((prev) =>
      prev.family === urlFamily ? prev : filtersForFamily(urlFamily, assigned),
    );
    setApplied((prev) => {
      if (prev.family === urlFamily) return prev;
      setPage(1);
      return filtersForFamily(urlFamily, assigned);
    });
  }, [urlFamily, assignedSteps.yarane, assignedSteps.mostamari]);

  useEffect(() => {
    const ac = new AbortController();
    let alive = true;
    const timeoutId = window.setTimeout(() => ac.abort(), 45_000);
    setLoading(true);
    setError(null);
    setPayedCounts({});
    setPayedLoading({});
    setKey3Map({});
    setKeysLoading({});

    (async () => {
      try {
        const params = txnFiltersToParams(applied, {
          page: String(page),
        });
        const res = await fetch(`/api/armaghan/transactions?${params}`, {
          signal: ac.signal,
        });
        const data = await res.json();
        if (!alive) return;
        if (!res.ok || !data.ok) {
          setError(data.message || "بارگذاری ناموفق");
          return;
        }
        setItems(Array.isArray(data.items) ? data.items : []);
        setTotal(Number(data.total || 0));
        setTotalPages(Number(data.totalPages || 1));
        const returnedPage = Number(data.page || page);
        if (Number.isFinite(returnedPage) && returnedPage >= 1 && returnedPage !== page) {
          setPage(returnedPage);
        }
        setDb(data.dbLabel || data.db || "");
      } catch (err) {
        if (!alive) return;
        if (err instanceof DOMException && err.name === "AbortError") {
          setError(
            "بارگذاری طولانی شد — فیلتر نوع/محل تأمین را ساده‌تر کنید یا هدف دیتابیس را عوض کنید",
          );
          setItems([]);
          return;
        }
        setError("خطای شبکه");
      } finally {
        window.clearTimeout(timeoutId);
        if (alive) setLoading(false);
      }
    })();

    return () => {
      alive = false;
      window.clearTimeout(timeoutId);
      ac.abort();
    };
  }, [applied, page, dbEpoch]);

  const family =
    applied.family === "mostamari" ? "mostamari" : "yarane";

  async function loadPayedRows(trId: number) {
    if (payedLoading[trId] || payedCounts[trId] != null) return;
    setPayedLoading((s) => ({ ...s, [trId]: true }));
    try {
      const res = await fetch(
        `/api/armaghan/transactions/${trId}/stats?family=${family}&fields=payedRows`,
      );
      const data = await res.json();
      if (res.ok && data.ok) {
        setPayedCounts((s) => ({
          ...s,
          [trId]: Number(data.payedRows || 0),
        }));
      }
    } catch {
      /* keep dash */
    } finally {
      setPayedLoading((s) => ({ ...s, [trId]: false }));
    }
  }

  async function loadKeys(trId: number) {
    if (keysLoading[trId] || key3Map[trId] !== undefined) return;
    setKeysLoading((s) => ({ ...s, [trId]: true }));
    try {
      const res = await fetch(
        `/api/armaghan/transactions/${trId}/stats?family=${family}&fields=keys`,
      );
      const data = await res.json();
      if (res.ok && data.ok) {
        setKey3Map((s) => ({
          ...s,
          [trId]: data.key3 ? String(data.key3) : null,
        }));
      }
    } catch {
      /* keep dash */
    } finally {
      setKeysLoading((s) => ({ ...s, [trId]: false }));
    }
  }

  /**
   * PC download streams live pay rows — does not need Armaghan FileName/Key3
   * (approve never writes those). Block only true drafts.
   */
  function isDraftTxn(item: (typeof items)[number] | undefined) {
    if (item?.writtenToMain) return false;
    // mostamari: Ky (Key1) is set on approve; ListToken/Key2 often stays null.
    // yarane: Key2 is set on approve. Main-table rows also mean it is not a draft.
    if (family === "mostamari") {
      return !(item?.Key1 || "").trim();
    }
    return !(item?.Key2 || "").trim();
  }

  function openDiskettePrompt(trId: number) {
    const item = items.find((x) => x.Id === trId);
    const draft = isDraftTxn(item);
    if (draft) {
      if (!canDownloadDraft) {
        setError(
          "این تراکنش پیش‌نویس است — برای دانلود، «دانلود پیش‌نویس» را در تنظیمات دسترسی فعال کنید",
        );
        return;
      }
    } else if (!canDownloadDiskette) {
      return;
    }
    setError(null);
    setDisketteMsg(null);
    setDisketteTrId(trId);
  }

  function startMostamariZipDownload(trId: number) {
    if (!canDownloadDiskette) return;
    const progressId =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    lastProgressSample.current = null;
    setMostamariProgress({
      id: progressId,
      status: "preparing",
      bytesProduced: 0,
      estimatedBytes: null,
      rows: null,
      parts: null,
      trId,
      speedBps: null,
    });
    setError(null);
    setDisketteMsg(
      `دانلود ZIP اکسل محب تراکنش #${trId} شروع شد (شناسه گیرنده به‌صورت متن · با شبا · همه ملیت‌ها).`,
    );
    startUrlDownload(
      `/api/wizard/mostamari/export?trId=${trId}&format=moheb-xlsx&ibn=with-ibn&nation=all&bundle=zip&partSize=19500&progressId=${encodeURIComponent(progressId)}`,
    );
  }

  const columns = ["Id", "Title", "Date", "Registrar", "currentStepLabel", "payedRows", "Key2", "Key3"];
  const rows = useMemo(
    () =>
      items.map((r) => ({
        Id: r.Id,
        Title: formatTxnTitleFa(r.Title),
        Date: formatFaDate(r.Date),
        Registrar: r.RegistrarLabel || r.Registrar,
        currentStepLabel: r.currentStepLabel || "—",
        payedRows: payedCounts[r.Id] ?? null,
        Key2: null,
        Key3: null,
      })),
    [items, payedCounts],
  );

  function applyFilters(next?: TxnFilterValues) {
    let f = next || filters;
    const fam = f.family === "mostamari" ? "mostamari" : "yarane";
    const assigned = fam === "mostamari" ? assignedSteps.mostamari : assignedSteps.yarane;
    if (f.family !== applied.family && !f.status && assigned) {
      f = { ...f, status: assigned };
    }
    setFilters(f);
    setApplied(f);
    setPage(1);
    const current =
      searchParams.get("family") === "mostamari" ? "mostamari" : "yarane";
    if (current !== fam) {
      router.replace(fam === "yarane" ? "/" : `/?family=${fam}`);
    }
  }

  const progressPercent = mostamariProgress
    ? mostamariProgress.status === "complete"
      ? 100
      : mostamariProgress.estimatedBytes
        ? Math.min(
            99,
            Math.floor(
              (mostamariProgress.bytesProduced /
                mostamariProgress.estimatedBytes) *
                100,
            ),
          )
        : null
    : null;

  return (
    <div className="txn-layout">
      <aside className="txn-layout__filters panel p-3 space-y-2">
        <div className="text-sm font-semibold">فیلترها</div>
        {isAdmin ? (
          <div className="text-[11px] text-[var(--ink-soft)] leading-5">
            {db || "…"} · {statusLabelFa(applied.status, applied.family)}
          </div>
        ) : null}
        <TxnFilterBar
          value={filters}
          onChange={setFilters}
          loading={loading}
          hidePeopleList
          clearDefaults={{
            status:
              applied.family === "mostamari"
                ? assignedSteps.mostamari
                : assignedSteps.yarane,
            family: applied.family,
          }}
          onApply={applyFilters}
        />
        {error ? (
          <div className="rounded-xl bg-[#fde6e9] text-[var(--bad)] px-3 py-2 text-xs">
            {error}
          </div>
        ) : null}
        {disketteMsg ? (
          <div className="rounded-xl bg-[#e8f4ee] text-[#1f7a4d] px-3 py-2 text-xs">
            {disketteMsg}
          </div>
        ) : null}
        {mostamariProgress ? (
          <div
            className="rounded-xl border border-[var(--line)] bg-white/70 px-3 py-2.5 space-y-2 text-xs"
            role="status"
            aria-live="polite"
          >
            <div className="flex items-center justify-between gap-2">
              <span>
                {mostamariProgress.status === "preparing"
                  ? "در حال آماده‌سازی خروجی…"
                  : mostamariProgress.status === "streaming"
                    ? "در حال ساخت و ارسال ZIP…"
                    : mostamariProgress.status === "complete"
                      ? "ساخت ZIP کامل شد؛ ذخیره مرورگر ممکن است ادامه داشته باشد."
                      : mostamariProgress.status === "cancelled"
                        ? "دانلود لغو شد."
                        : "ساخت ZIP ناموفق بود."}
              </span>
              {progressPercent !== null ? (
                <span className="shrink-0 font-semibold">
                  {progressPercent.toLocaleString("fa-IR")}٪
                </span>
              ) : null}
            </div>
            <div
              className="h-2 overflow-hidden rounded-full bg-[#e7eceb]"
              role="progressbar"
              aria-label="پیشرفت ساخت فایل ZIP"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progressPercent ?? undefined}
              aria-valuetext={
                progressPercent === null
                  ? "در حال آماده‌سازی"
                  : `${progressPercent}٪`
              }
            >
              <div
                className={`h-full rounded-full bg-[var(--brand)] transition-[width] duration-300 ${
                  progressPercent === null
                    ? "w-1/4 motion-safe:animate-pulse"
                    : ""
                }`}
                style={
                  progressPercent === null
                    ? undefined
                    : { width: `${progressPercent}%` }
                }
              />
            </div>
            {mostamariProgress.estimatedBytes !== null ? (
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[var(--ink-soft)]">
                <span>
                  {formatBytesFa(mostamariProgress.bytesProduced)} از حدود{" "}
                  {formatBytesFa(mostamariProgress.estimatedBytes)}
                </span>
                {mostamariProgress.speedBps !== null &&
                progressIsActive ? (
                  <span>{formatBytesFa(mostamariProgress.speedBps)} / ثانیه</span>
                ) : null}
              </div>
            ) : null}
            {mostamariProgress.parts ? (
              <div className="text-[var(--ink-soft)]">
                {mostamariProgress.rows?.toLocaleString("fa-IR")} ردیف ·{" "}
                {mostamariProgress.parts.toLocaleString("fa-IR")} بخش
              </div>
            ) : null}
          </div>
        ) : null}
      </aside>

      <div className="txn-layout__table panel overflow-hidden">
        <div className="p-3 border-b border-[var(--line)]">
          <TxnTableToolbar
            value={filters}
            onChange={setFilters}
            loading={loading}
            onApply={applyFilters}
          />
        </div>
        <div className="p-3 sm:p-4">
          <FaDataTable
            columns={columns}
            rows={rows}
            empty={
              applied.status
                ? `تراکنشی در مرحله «${statusLabelFa(applied.status, applied.family)}» نیست`
                : "تراکنشی نیست"
            }
            columnTitles={{ Key2: "استعلامات" }}
            rowKey={(row) => Number(row.Id)}
            onRowClick={(row) => {
              const id = Number(row.Id);
              if (family === "mostamari") {
                const item = items.find((x) => x.Id === id);
                const ky = (item?.Key1 || "").trim();
                const kyQ = ky ? `&ky=${encodeURIComponent(ky)}` : "";
                router.push(
                  `/request/new?family=mostamari&trId=${id}${kyQ}`,
                );
                return;
              }
              router.push(`/request/new?trId=${id}`);
            }}
            page={page}
            totalPages={totalPages}
            total={total}
            loading={loading}
            onPageChange={setPage}
            renderCell={(col, row) => {
              const id = Number(row.Id);
              if (col === "payedRows") {
                return (
                  <LazyPayedRowsCell
                    value={
                      typeof row.payedRows === "number" ? row.payedRows : null
                    }
                    loading={!!payedLoading[id]}
                    onLoad={() => void loadPayedRows(id)}
                  />
                );
              }
              if (col === "Key2") {
                const item = items.find((x) => x.Id === id);
                const ky = (item?.Key1 || "").trim();
                const href =
                  family === "mostamari"
                    ? `/inquiries/moheb?family=mostamari&trId=${id}${ky ? `&ky=${encodeURIComponent(ky)}` : ""}`
                    : `/inquiries/moheb?family=yarane&trId=${id}`;
                return (
                  <a
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center rounded-lg p-1.5 text-[var(--bad)] hover:bg-[#fde6e9]"
                    title="استعلامات محب — مرحله محب و گزارش مغایرت"
                    aria-label={`استعلامات محب تراکنش ${id}`}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <MohebInquiryIcon />
                  </a>
                );
              }
              if (col === "Key3") {
                const loaded = key3Map[id] !== undefined;
                const fileOnShare = !!key3Map[id];
                const item = items.find((x) => x.Id === id);
                const isDraftRow = isDraftTxn(item);

                if (
                  (isDraftRow && canDownloadDraft) ||
                  (!isDraftRow && canDownloadDiskette)
                ) {
                  return (
                    <button
                      type="button"
                      className="inline-flex items-center justify-center rounded-lg p-1.5 text-[var(--brand)] hover:bg-[#e8f6f4]"
                      title={
                        isDraftRow
                          ? "دانلود دیسکت پیش‌نویس — انتخاب قالب"
                          : fileOnShare
                            ? "دانلود دیسکت (فایل ارمغان هم ثبت شده) — انتخاب قالب"
                            : "دانلود دیسکت — انتخاب قالب"
                      }
                      aria-label={`دانلود دیسکت تراکنش ${id}${isDraftRow ? " (پیش‌نویس)" : ""}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        openDiskettePrompt(id);
                      }}
                    >
                      <DownloadDisketteIcon />
                    </button>
                  );
                }
                if (isDraftRow && canDownloadDiskette && !canDownloadDraft) {
                  return (
                    <button
                      type="button"
                      className="inline-flex items-center justify-center rounded-lg p-1.5 text-[var(--ink-soft)] opacity-40 cursor-not-allowed"
                      title="پیش‌نویس — نیاز به دسترسی «دانلود پیش‌نویس»"
                      aria-label={`دانلود دیسکت تراکنش ${id} (پیش‌نویس)`}
                      aria-disabled="true"
                      onClick={(e) => {
                        e.stopPropagation();
                        setError(
                          "این تراکنش پیش‌نویس است — برای دانلود، «دانلود پیش‌نویس» را در تنظیمات دسترسی فعال کنید",
                        );
                      }}
                    >
                      <DownloadDisketteIcon />
                    </button>
                  );
                }
                return (
                  <LazyDashCell
                    loaded={loaded}
                    loading={!!keysLoading[id]}
                    onLoad={() => void loadKeys(id)}
                    title="بارگذاری وضعیت دیسکت بانک"
                    icon={<DownloadDisketteIcon />}
                  >
                    {loaded ? (fileOnShare ? "✓" : "—") : null}
                  </LazyDashCell>
                );
              }
              return undefined;
            }}
          />
        </div>
      </div>

      {disketteTrId != null && family === "mostamari" ? (
        <MostamariDisketteDownloadDialog
          open
          trId={disketteTrId}
          payedRowsHint={payedCounts[disketteTrId] || 0}
          kyCode={
            (items.find((x) => x.Id === disketteTrId)?.Key1 || "").trim() ||
            null
          }
          canDownload={
            isDraftTxn(items.find((x) => x.Id === disketteTrId))
              ? canDownloadDraft
              : canDownloadDiskette
          }
          onClose={() => setDisketteTrId(null)}
          onMessage={(m) => {
            setDisketteMsg(m);
            setError(null);
          }}
          onError={(m) => {
            setError(m);
            if (m) setDisketteMsg(null);
          }}
        />
      ) : null}

      {disketteTrId != null && family === "yarane" ? (
        <YaraneDisketteDownloadDialog
          open
          trId={disketteTrId}
          payedRowsHint={payedCounts[disketteTrId] || 0}
          fromDraft={isDraftTxn(items.find((x) => x.Id === disketteTrId))}
          canDownload={
            isDraftTxn(items.find((x) => x.Id === disketteTrId))
              ? canDownloadDraft
              : canDownloadDiskette
          }
          onClose={() => setDisketteTrId(null)}
          onMessage={(m) => {
            setDisketteMsg(m);
            setError(null);
          }}
          onError={(m) => {
            setError(m);
            if (m) setDisketteMsg(null);
          }}
        />
      ) : null}
    </div>
  );
}
