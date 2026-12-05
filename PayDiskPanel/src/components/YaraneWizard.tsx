"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { FaDataTable } from "@/components/FaDataTable";
import { LoadingBlock, LoadingSpinner } from "@/components/LoadingSpinner";
import { PersianDatePicker } from "@/components/PersianDatePicker";
import { SayahMatchPanel } from "@/components/SayahMatchPanel";
import {
  defaultYaraneTxnTitle,
  formatFaDateForTitle,
  formatTxnTitleFa,
} from "@/lib/format";
import {
  WIZARD_STEPS,
  getYaraneDocType,
  normalizeWizardStep,
  type WizardStepId,
  type YaraneDocType,
} from "@/lib/wizard/yarane-types";
import {
  MOSTAMARI_EXPORT_IBN_SCOPES,
  suggestMostamariExport,
  type MostamariExportIbnScope,
} from "@/lib/mostamari/export-formats";
import {
  YARANE_EXPORT_FORMATS,
  type YaraneExportFormat,
} from "@/lib/yarane/export-formats";
import { UiSelect } from "@/components/UiSelect";

type Family = "yarane" | "mostamari" | null;

function todayIso() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function stepIndex(id: WizardStepId) {
  return WIZARD_STEPS.findIndex((s) => s.id === id);
}

function SupplySelect({
  id,
  value,
  onChange,
  docTypes,
  extraTypes,
  disabled,
}: {
  id: string;
  value: number | "";
  onChange: (v: number | "") => void;
  docTypes: YaraneDocType[];
  extraTypes: YaraneDocType[];
  disabled?: boolean;
}) {
  const options = [
    ...docTypes.map((t) => ({
      value: String(t.supplyLocationId),
      label: `#${t.supplyLocationId} · ${t.shortFa}`,
      title: t.titleFa || t.shortFa,
    })),
    ...extraTypes.map((t) => ({
      value: String(t.supplyLocationId),
      label: `#${t.supplyLocationId} · ${t.shortFa}`,
      title: `${t.titleFa || t.shortFa} · خارج از فهرست اصلی سند`,
    })),
  ];
  return (
    <UiSelect
      id={id}
      searchable={!disabled}
      searchPlaceholder="جستجوی کد یا عنوان…"
      placeholder="انتخاب کنید…"
      value={value === "" ? "" : String(value)}
      options={options}
      disabled={disabled}
      onChange={(v) => {
        if (disabled) return;
        onChange(v ? Number(v) : "");
      }}
    />
  );
}

function SupplyLockedLabel({
  selectedType,
  supplyLocationId,
}: {
  selectedType: YaraneDocType | null;
  supplyLocationId: number | "";
}) {
  if (selectedType) {
    return (
      <div className="mt-2 text-sm font-semibold">
        #{selectedType.supplyLocationId} · {selectedType.shortFa}
        <div className="text-xs font-normal text-[var(--ink-soft)] mt-1 leading-5">
          {selectedType.titleFa}
        </div>
      </div>
    );
  }
  if (supplyLocationId !== "") {
    return (
      <div className="mt-2 text-sm font-semibold">#{supplyLocationId}</div>
    );
  }
  return (
    <div className="mt-2 text-sm text-[var(--bad)]">
      محل تأمین مشخص نیست — از مرحله «محل تأمین اعتبار» انتخاب کنید
    </div>
  );
}

export function YaraneWizard() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlTrId = Number(searchParams.get("trId") || 0) || null;
  const urlType =
    Number(searchParams.get("type") || searchParams.get("supply") || 0) || null;

  const [step, setStep] = useState<WizardStepId>("family");
  const [family, setFamily] = useState<Family>(null);
  const [supplyLocationId, setSupplyLocationId] = useState<number | "">(
    () => (urlType && urlType > 0 ? urlType : ""),
  );
  /** After leaving «محل تأمین»، supply (and family) stay read-only. */
  const [priorStepsLocked, setPriorStepsLocked] = useState(
    () => !!(urlTrId || (urlType && urlType > 0)),
  );
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(todayIso());
  const [trId, setTrId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadingTxn, setLoadingTxn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [labOk, setLabOk] = useState(false);
  const [db, setDb] = useState("");
  const [payedRows, setPayedRows] = useState(0);
  const [supplyCount, setSupplyCount] = useState(0);
  const [subsidySum, setSubsidySum] = useState(0);
  const [sampleRows, setSampleRows] = useState<Record<string, unknown>[]>([]);
  const [samplePage, setSamplePage] = useState(1);
  const [sampleTotalPages, setSampleTotalPages] = useState(1);
  const [sampleTotal, setSampleTotal] = useState(0);
  const [listRows, setListRows] = useState<Record<string, unknown>[]>([]);
  const [listCols, setListCols] = useState<string[]>([]);
  const [listPage, setListPage] = useState(1);
  const [listTotalPages, setListTotalPages] = useState(1);
  const [listTotal, setListTotal] = useState(0);
  const [listLoaded, setListLoaded] = useState(false);
  /** all | deviations — list filter */
  const [listIbnScope, setListIbnScope] = useState<"all" | "deviations">("all");
  const [exportFormat, setExportFormat] =
    useState<YaraneExportFormat>("csv-excel");
  const [exportBusy, setExportBusy] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [approved, setApproved] = useState(false);
  const [key2, setKey2] = useState<string | null>(null);
  const [key3, setKey3] = useState<string | null>(null);
  const [docTypes, setDocTypes] = useState<YaraneDocType[]>([]);
  const [extraTypes, setExtraTypes] = useState<YaraneDocType[]>([]);
  const [canCreate, setCanCreate] = useState(true);
  const [canApproveAccess, setCanApproveAccess] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [calcDraft, setCalcDraft] = useState(false);
  const [paySource, setPaySource] = useState<"live" | "draft" | "none">("none");
  const [sayahChecked, setSayahChecked] = useState(false);
  const [sayahGateOk, setSayahGateOk] = useState(false);
  /** User skipped Sayah (any role). */
  const [sayahSkipped, setSayahSkipped] = useState(false);
  const [sayahBusy, setSayahBusy] = useState(false);
  /** Exclusive highlight on list toolbar (only one primary at a time). */
  const [listActionActive, setListActionActive] = useState<
    "refresh" | "deviations" | "download" | null
  >(null);
  /** گزارش پیش‌نویس: show deviations only after «مغایرت شبا» detail */
  const [checkShowDeviations, setCheckShowDeviations] = useState(false);
  const [checkDevRows, setCheckDevRows] = useState<Record<string, unknown>[]>(
    [],
  );
  const [checkDevCols, setCheckDevCols] = useState<string[]>([]);
  const [checkDevMsg, setCheckDevMsg] = useState<string | null>(null);
  const [checkDevPage, setCheckDevPage] = useState(1);
  const [checkDevTotalPages, setCheckDevTotalPages] = useState(1);
  const [checkDevTotal, setCheckDevTotal] = useState(0);
  const [compareBusy, setCompareBusy] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareError, setCompareError] = useState<string | null>(null);
  const [compareResult, setCompareResult] = useState<{
    messageFa?: string;
    noteFa?: string;
    allMatch?: boolean;
    mismatchCount?: number;
    done?: {
      calculated?: boolean;
      peopleList?: boolean;
      bankDisk?: boolean;
      gate?: string | null;
    };
    diffs?: Array<{
      field: string;
      labelFa: string;
      ours: string;
      ops: string;
      match: boolean;
    }>;
  } | null>(null);

  const selectedType = useMemo(() => {
    if (supplyLocationId === "") return null;
    const id = Number(supplyLocationId);
    return (
      docTypes.find((t) => t.supplyLocationId === id) ||
      extraTypes.find((t) => t.supplyLocationId === id) ||
      getYaraneDocType(id)
    );
  }, [supplyLocationId, docTypes, extraTypes]);

  const idx = stepIndex(step);

  const loadTxn = useCallback(async (id: number) => {
    setLoadingTxn(true);
    setError(null);
    try {
      const res = await fetch(`/api/wizard/yarane?trId=${id}`);
      const data = await res.json();
      setLabOk(!!data.labWrites);
      setDb(data.dbLabel || data.db || "");
      if (Array.isArray(data.types)) setDocTypes(data.types);
      if (Array.isArray(data.extraTypes)) setExtraTypes(data.extraTypes);
      if (data.access) {
        setCanCreate(!!data.access.canCreate);
        setCanApproveAccess(!!data.access.canApprove);
        setIsAdmin(data.access.role === "admin");
      }
      if (!res.ok || !data.ok || !data.transaction) {
        // Only probe mostamari on clear 404 — avoid doubling a slow/failed load.
        if (res.status === 404) {
          try {
            const mRes = await fetch(`/api/wizard/mostamari?trId=${id}`);
            const mData = await mRes.json();
            if (mRes.ok && mData.ok && mData.header?.Id) {
              const typeQ = mData.header.typeId
                ? `&type=${encodeURIComponent(mData.header.typeId)}`
                : "";
              router.replace(
                `/request/new?family=mostamari&trId=${id}${typeQ}`,
              );
              return;
            }
          } catch {
            /* fall through */
          }
        }
        setError(data.message || "بارگذاری تراکنش ناموفق");
        return;
      }
      const t = data.transaction;
      setFamily("yarane");
      setTrId(Number(t.trId));
      {
        const raw = String(t.title || "");
        const fa = formatTxnTitleFa(raw);
        setTitle(fa === "—" ? "" : fa);
      }
      setDate(t.date || todayIso());
      {
        const fromApi = t.supplyLocationId ? Number(t.supplyLocationId) : 0;
        const fromUrl = urlType && urlType > 0 ? urlType : 0;
        const nextSupply = fromApi || fromUrl;
        if (nextSupply > 0) {
          setSupplyLocationId(nextSupply);
          setPriorStepsLocked(true);
          // Keep type in URL so refresh / soft-nav does not drop supply
          const want = `/request/new?trId=${Number(t.trId)}&type=${nextSupply}`;
          if (
            typeof window !== "undefined" &&
            `${window.location.pathname}${window.location.search}` !== want
          ) {
            router.replace(want);
          }
        }
      }
      setPayedRows(Number(t.payedRows || 0));
      setSupplyCount(Number(t.supplyCount || 0));
      setSubsidySum(Number(t.subsidySum || 0));
      setSampleRows(t.sampleRows || []);
      setSamplePage(Number(t.samplePage || 1));
      setSampleTotalPages(Number(t.sampleTotalPages || 1));
      setSampleTotal(Number(t.sampleTotal || t.payedRows || 0));
      setKey2(t.key2 != null ? String(t.key2) : null);
      setKey3(t.key3 != null ? String(t.key3) : null);
      setApproved(!!t.approved);
      setCompareResult(null);
      setCompareOpen(false);
      setCompareError(null);
      if (typeof data.calcDraft === "boolean") setCalcDraft(!!data.calcDraft);
      {
        const ps = String(t.paySource || "");
        setPaySource(
          ps === "draft" || ps === "live" || ps === "none"
            ? ps
            : Number(t.payedRows || 0) > 0
              ? "live"
              : "none",
        );
      }
      {
        const next = normalizeWizardStep(String(t.step || "sayahMatch"));
        setStep(next);
      }
      setMsg(`تراکنش #${t.trId}`);
    } catch {
      setError("خطای شبکه در بارگذاری تراکنش");
    } finally {
      setLoadingTxn(false);
    }
  }, [router, urlType]);

  function clearWizardState() {
    setStep("family");
    setFamily(null);
    setSupplyLocationId("");
    setPriorStepsLocked(false);
    setTitle("");
    setDate(todayIso());
    setTrId(null);
    setPayedRows(0);
    setSupplyCount(0);
    setSubsidySum(0);
    setSampleRows([]);
    setSamplePage(1);
    setSampleTotalPages(1);
    setSampleTotal(0);
    setListRows([]);
    setListCols([]);
    setListPage(1);
    setListTotalPages(1);
    setListTotal(0);
    setListLoaded(false);
    setListIbnScope("all");
    setListActionActive(null);
    setExportModalOpen(false);
    setExportBusy(false);
    setApproved(false);
    setKey2(null);
    setKey3(null);
    setCompareResult(null);
    setCompareOpen(false);
    setCompareError(null);
    setPaySource("none");
    setSayahChecked(false);
    setSayahGateOk(false);
    setSayahSkipped(false);
    setMsg(null);
    setError(null);
  }

  const refreshDbMeta = useCallback(async () => {
    try {
      const res = await fetch("/api/wizard/yarane");
      const d = await res.json();
      if (typeof d.labWrites === "boolean") setLabOk(!!d.labWrites);
      if (typeof d.calcDraft === "boolean") setCalcDraft(!!d.calcDraft);
      setDb(d.dbLabel || d.db || "");
      if (Array.isArray(d.types)) setDocTypes(d.types);
      if (Array.isArray(d.extraTypes)) setExtraTypes(d.extraTypes);
      if (d.access) {
        setCanCreate(!!d.access.canCreate);
        setCanApproveAccess(!!d.access.canApprove);
        setIsAdmin(d.access.role === "admin");
      }
    } catch {
      /* keep last known labOk/db — don't flash false read-only */
    }
  }, []);

  useEffect(() => {
    if (urlTrId) {
      void loadTxn(urlTrId);
      return;
    }
    // Soft-nav from /request/new?trId=… → /request/new keeps the page mounted;
    // clear local state so «درخواست جدید» actually starts fresh.
    clearWizardState();
    void refreshDbMeta();
  }, [urlTrId, loadTxn, refreshDbMeta]);

  useEffect(() => {
    const onDb = () => {
      if (urlTrId) void loadTxn(urlTrId);
      else void refreshDbMeta();
    };
    window.addEventListener("paydisk-db-changed", onDb);
    const onStorage = (e: StorageEvent) => {
      if (e.key === "paydisk-db-target") onDb();
    };
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("paydisk-db-changed", onDb);
      window.removeEventListener("storage", onStorage);
    };
  }, [urlTrId, loadTxn, refreshDbMeta]);

  async function post(action: string, body: Record<string, unknown> = {}) {
    setBusy(true);
    setError(null);
    setMsg(null);
    try {
      const res = await fetch("/api/wizard/yarane", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...body }),
      });
      const data = await res.json();
      if (data.db) setDb(String(data.db));
      if (typeof data.labWrites === "boolean") setLabOk(!!data.labWrites);
      if (!res.ok || !data.ok) {
        setError(data.message || "خطا");
        return null;
      }
      setMsg(data.result?.message || "OK");
      return data;
    } catch {
      setError("خطای شبکه");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function createTxn() {
    if (!selectedType) return;
    const defaultTitle =
      title.trim() || defaultYaraneTxnTitle(selectedType.shortFa, date);
    const data = await post("create", {
      title: defaultTitle,
      date,
      // Description nvarchar(100): keep `#id · short` so loadTxn restores supply
      // (Key1 stays NULL for Armaghan).
      description: `#${selectedType.supplyLocationId} · ${
        selectedType.shortFa || selectedType.titleFa || ""
      }`.slice(0, 100),
      supplyLocationId: selectedType.supplyLocationId,
    });
    if (!data) return;
    const newId = Number(data.result.trId);
    setTitle(defaultTitle);
    setTrId(newId);
    if (data.result.supplyLocationId) {
      setSupplyLocationId(Number(data.result.supplyLocationId));
    } else {
      setSupplyLocationId(selectedType.supplyLocationId);
    }
    setStep("sayahMatch");
    router.replace(
      `/request/new?trId=${newId}&type=${selectedType.supplyLocationId}`,
    );
  }

  async function runCompare() {
    if (!trId) return;
    setCompareBusy(true);
    setCompareError(null);
    setCompareOpen(true);
    try {
      const res = await fetch(
        `/api/wizard/yarane?action=compare&trId=${trId}`,
      );
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setCompareResult(null);
        setCompareError(data.message || "مقایسه ناموفق");
        return;
      }
      setCompareResult(data);
    } catch {
      setCompareResult(null);
      setCompareError("خطای شبکه در مقایسه");
    } finally {
      setCompareBusy(false);
    }
  }

  const hasPeopleListDone = !!(key2 && String(key2).trim());
  const hasBankDone = !!(key3 && String(key3).trim());
  const txnDoneStatus =
    trId != null ? (
      <div className="rounded-xl border border-[var(--line)] bg-[var(--paper)] p-3 space-y-3">
        <div className="text-sm font-semibold">وضعیت فعلی تراکنش (خواندن از دیتابیس)</div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
          <div className="rounded-lg border border-[var(--line)] bg-white px-2.5 py-2">
            <div className="text-[var(--ink-soft)]">محاسبه</div>
            <div className="font-semibold mt-0.5">
              {payedRows > 0
                ? `${payedRows.toLocaleString("fa-IR")} ردیف`
                : "انجام نشده"}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--line)] bg-white px-2.5 py-2">
            <div className="text-[var(--ink-soft)]">محل تأمین</div>
            <div className="font-semibold mt-0.5 leading-5">
              {selectedType
                ? selectedType.shortFa
                : supplyLocationId !== ""
                  ? `#${supplyLocationId}`
                  : "—"}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--line)] bg-white px-2.5 py-2">
            <div className="text-[var(--ink-soft)]">لیست افراد</div>
            <div className="font-semibold mt-0.5">
              {hasPeopleListDone ? "انجام شده" : "انجام نشده"}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--line)] bg-white px-2.5 py-2">
            <div className="text-[var(--ink-soft)]">دیسکت بانک</div>
            <div className="font-semibold mt-0.5">
              {hasBankDone ? "انجام شده" : "انجام نشده"}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          <button
            type="button"
            className="btn btn-ghost text-xs"
            disabled={compareBusy || !trId}
            onClick={() => void runCompare()}
          >
            {compareBusy ? <LoadingSpinner size="sm" inline /> : null}
            اگر محاسبه می‌کردیم — مقایسه با سند
          </button>
          <span className="text-[11px] text-[var(--ink-soft)]">
            بدون نوشتن؛ فقط مقایسه کوئری پنل با سند عملیات
          </span>
        </div>
        {compareOpen ? (
          <div className="rounded-xl border border-[var(--line)] bg-white p-3 space-y-2 text-xs">
            {compareError ? (
              <p className="text-[var(--bad)]">{compareError}</p>
            ) : compareBusy ? (
              <p className="text-[var(--ink-soft)]">در حال مقایسه…</p>
            ) : compareResult ? (
              <>
                <p
                  className={
                    compareResult.allMatch
                      ? "text-[var(--brand)] font-semibold"
                      : "text-[var(--accent)] font-semibold"
                  }
                >
                  {compareResult.messageFa}
                </p>
                {compareResult.done?.gate ? (
                  <p className="text-[var(--ink-soft)]">
                    دروازه سند: {compareResult.done.gate}
                  </p>
                ) : null}
                {compareResult.noteFa ? (
                  <p className="text-[var(--ink-soft)] leading-5">
                    {compareResult.noteFa}
                  </p>
                ) : null}
                <div className="overflow-auto">
                  <table className="data text-xs w-full">
                    <thead>
                      <tr>
                        <th>فیلد</th>
                        <th>پنل (ما)</th>
                        <th>سند عملیات</th>
                        <th>نتیجه</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(compareResult.diffs || []).map((d) => (
                        <tr key={d.field}>
                          <td>{d.labelFa}</td>
                          <td className="wrap">{d.ours}</td>
                          <td className="wrap">{d.ops}</td>
                          <td>{d.match ? "✓" : "≠"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : null}
          </div>
        ) : null}
      </div>
    ) : null;

  async function runCalculate() {
    if (!trId || supplyLocationId === "") return;
    const data = await post("calculate", {
      trId,
      supplyLocationId: Number(supplyLocationId),
    });
    if (!data) return;
    setPayedRows(Number(data.result.payedRows || 0));
    setSupplyCount(Number(data.result.supplyCount || 0));
    setCheckShowDeviations(false);
    setCheckDevRows([]);
    if (data.result?.dryRun) setPaySource("live");
    else if (data.result?.draft) setPaySource("draft");
    else if (Number(data.result.payedRows || 0) > 0) setPaySource("live");
    setMsg(data.result?.message || "محاسبه انجام شد");
    await loadReviewSummary();
  }

  /** Aggregates only — do not load the full calculated sample table. */
  async function loadReviewSummary() {
    if (!trId) return;
    const data = await post("review", {
      trId,
      page: 1,
      pageSize: 15,
      includeSample: false,
    });
    if (!data) return;
    setPayedRows(Number(data.result.payedRows || 0));
    setSupplyCount(Number(data.result.supplyCount || 0));
    setSubsidySum(Number(data.result.subsidySum || 0));
    setSampleRows([]);
    setSampleTotal(Number(data.result.payedRows || 0));
  }

  async function loadShebaDeviations(
    page = 1,
    target: "report" | "payList" = "report",
    opts?: { refreshSayah?: boolean },
  ) {
    if (!trId) {
      setError("تراکنش مشخص نیست");
      return;
    }
    if (payedRows <= 0 && !key2) {
      const needCalc =
        "هنوز ردیف محاسبه‌ای نیست — ابتدا در مرحله «محاسبه پیش‌نویس» محاسبه را اجرا کنید";
      setError(needCalc);
      setMsg(null);
      if (target === "report") {
        setCheckShowDeviations(true);
        setCheckDevRows([]);
        setCheckDevCols([]);
        setCheckDevMsg(needCalc);
        setCheckDevPage(1);
        setCheckDevTotalPages(1);
        setCheckDevTotal(0);
      } else {
        setListIbnScope("deviations");
        setListRows([]);
        setListCols([]);
        setListLoaded(true);
        setListTotal(0);
        setListPage(1);
        setListTotalPages(1);
      }
      return;
    }
    /** Report step: 5 rows/page. Pay list keeps 25. */
    const pageSize = target === "report" ? 5 : 25;
    /** First click may hit Sayah; pagination + re-open reuse server cache. */
    const refreshSayah = opts?.refreshSayah ?? false;
    const data = await post("sheba_deviations", {
      trId,
      page,
      pageSize,
      sayahLimit: 40,
      refreshSayah,
    });
    if (!data) return;
    const rows = data.result.rows || [];
    const cols = data.result.columns || [];
    const msg =
      data.result.message ||
      (rows.length
        ? `${Number(data.result.total || rows.length).toLocaleString("fa-IR")} مغایرت شبا`
        : "مغایرت شبایی یافت نشد");
    if (target === "report") {
      setCheckShowDeviations(true);
      setCheckDevRows(rows);
      setCheckDevCols(cols);
      setCheckDevMsg(msg);
      setCheckDevPage(Number(data.result.page || page));
      setCheckDevTotalPages(Number(data.result.totalPages || 1));
      setCheckDevTotal(Number(data.result.total || 0));
      setMsg(msg);
    } else {
      setListIbnScope("deviations");
      setListRows(rows);
      setListCols(cols);
      setListPage(Number(data.result.page || page));
      setListTotalPages(Number(data.result.totalPages || 1));
      setListTotal(Number(data.result.total || 0));
      setListLoaded(true);
      setMsg(msg);
    }
  }

  async function loadPersonList(page = listPage) {
    if (!trId) return;
    const data = await post("person_list", {
      trId,
      page,
      pageSize: 25,
      ibnScope: "all",
    });
    if (!data) return;
    setListIbnScope("all");
    setListRows(data.result.rows || []);
    setListCols(data.result.columns || []);
    setListPage(Number(data.result.page || page));
    setListTotalPages(Number(data.result.totalPages || 1));
    setListTotal(Number(data.result.total || 0));
    setListLoaded(true);
  }

  const exportAdvice = useMemo(
    () => suggestMostamariExport(listTotal || payedRows),
    [listTotal, payedRows],
  );

  const canDownloadDiskette =
    !!trId && (payedRows > 0 || listLoaded || listTotal > 0);

  function openExportModal() {
    if (!canDownloadDiskette) return;
    setExportFormat(exportAdvice.format);
    setExportModalOpen(true);
  }

  function startDisketteDownload(
    format: YaraneExportFormat,
    ibnScope: MostamariExportIbnScope,
  ) {
    if (!canDownloadDiskette || !trId) return;
    const scopeLabel =
      MOSTAMARI_EXPORT_IBN_SCOPES.find((s) => s.id === ibnScope)?.labelFa ||
      ibnScope;
    setExportBusy(true);
    setExportModalOpen(false);
    setError(null);
    setMsg(
      `دانلود دیسکت (${scopeLabel}) شروع شد — فایل به‌صورت جریانی ذخیره می‌شود.`,
    );
    const url = `/api/wizard/yarane/export?trId=${trId}&format=${encodeURIComponent(format)}&ibn=${encodeURIComponent(ibnScope)}`;
    const a = document.createElement("a");
    a.href = url;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => setExportBusy(false), 2000);
  }

  async function approve() {
    if (!trId) return;
    if (!sayahGateOk && !sayahSkipped) {
      setError(
        "قبل از تایید باید تطبیق شبا (سیاح) برای مراکز این تراکنش بدون مغایرت باشد یا مرحله را رد کنید",
      );
      setStep("sayahMatch");
      return;
    }
    const data = await post("approve", {
      trId,
      sayahGateOk: sayahGateOk || sayahSkipped,
      sayahSkip: sayahSkipped,
    });
    if (!data) return;
    const k2 = data.result?.key2 != null ? String(data.result.key2) : null;
    if (k2) setKey2(k2);
    setApproved(true);
    setPaySource("live");
    setMsg(
      data.result?.message ||
        data.message ||
        `محاسبات تراکنش #${trId} تایید شد — پیش‌نویس به جدول اصلی منتقل شد`,
    );
    setStep("diskette");
  }

  async function cancelTxn() {
    if (!trId || !labOk) return;
    const ok = window.confirm(
      `لغو ایمن تراکنش #${trId}؟\n\n۱) پاک شدن Key2/Key3\n۲) حذف ردیف‌های محاسبه (PayedMakeOvers)\n۳) حذف هدر تراکنش\n\nاین کار برگشت‌پذیر نیست.`,
    );
    if (!ok) return;
    const again = window.confirm(
      `تایید نهایی: تراکنش #${trId} برای همیشه لغو شود؟`,
    );
    if (!again) return;
    const data = await post("cancel", { trId, deleteHeader: true });
    if (!data) return;
    setMsg(data.result?.message || `تراکنش #${trId} لغو شد`);
    clearWizardState();
    router.replace("/request/new");
  }

  function goToStep(next: WizardStepId) {
    setError(null);
    const normalized = normalizeWizardStep(next);
    if (
      normalized !== "sayahMatch" &&
      stepIndex(normalized) > stepIndex("sayahMatch") &&
      !sayahGateOk &&
      !sayahSkipped &&
      !approved
    ) {
      setError("ابتدا تطبیق شبا را کامل کنید یا «رد کردن» را بزنید");
      setStep("sayahMatch");
      return;
    }
    setStep(normalized);
    if (normalized === "payList" && trId) {
      setListPage(1);
      setListActionActive(null);
      setListRows([]);
      setListCols([]);
      setListTotal(0);
      setListTotalPages(1);
      setListLoaded(false);
      setListIbnScope("all");
    }
    if (normalized === "report" && trId) {
      setCheckShowDeviations(false);
      setCheckDevRows([]);
      void loadReviewSummary();
    }
  }

  function resetNew() {
    clearWizardState();
    router.replace("/request/new");
  }

  // Opening ?trId=…: hide stepper until load finishes so we don't flash «خانواده» then jump.
  const bootingExisting = !!urlTrId && loadingTxn && trId == null;

  return (
    <div className="space-y-5">
      {isAdmin ? (
        <div className="text-xs text-[var(--ink-soft)]">
          {db || (loadingTxn ? "…" : "")}
          {trId ? ` · تراکنش #${trId}` : urlTrId ? ` · تراکنش #${urlTrId}` : ""}
        </div>
      ) : null}

      {!loadingTxn && !labOk ? (
        <div className="rounded-xl bg-[#fff1db] text-[#a15c00] px-4 py-3 text-sm">
          نوشتن/محاسبه روی دیتابیس فعال ({db || "…"}) مجاز نیست — تولید (155) با
          دسترسی نوشتن یا آزمایشی را انتخاب کنید.
        </div>
      ) : null}

      {loadingTxn ? (
        <LoadingBlock label="بارگذاری تراکنش…" />
      ) : null}

      {bootingExisting ? null : (
      <>
      <nav
        className="stepper"
        style={{ gridTemplateColumns: `repeat(${WIZARD_STEPS.length}, minmax(0, 1fr))` }}
      >
        {WIZARD_STEPS.map((s, i) => {
          const state = i === idx ? "is-active" : i < idx ? "is-done" : "";
          return (
            <button
              key={s.id}
              type="button"
              className={`stepper-item ${state}`}
              onClick={() => goToStep(s.id)}
              title={s.optional ? `${s.label} (اختیاری)` : s.label}
            >
              <div className="stepper-dot">{i < idx ? "✓" : i + 1}</div>
              <div className="stepper-label">
                <div>{s.label}</div>
                {s.optional ? (
                  <div className="font-normal opacity-80 text-[10px] mt-0.5">اختیاری</div>
                ) : null}
              </div>
            </button>
          );
        })}
      </nav>

      {error ? (
        <div className="rounded-xl bg-[#fde6e9] text-[var(--bad)] px-4 py-3 text-sm">{error}</div>
      ) : null}
      {msg ? (
        <div className="rounded-xl bg-[#e8f4ee] text-[#1f7a4d] px-4 py-3 text-sm">
          {msg}
        </div>
      ) : null}

      {step === "family" ? (
        <div className="panel p-5 space-y-4">
          <h2 className="font-[family-name:var(--font-display)] text-2xl">نوع دیسکت را انتخاب کنید</h2>
          {priorStepsLocked ? (
            <>
              <div className="rounded-xl border border-[var(--line)] p-3 text-sm font-semibold">
                یارانه مراکز
              </div>
              <p className="text-[11px] text-[var(--ink-soft)]">
                از مرحله قبل قفل است — برای شروع دوباره از «درخواست جدید» استفاده کنید.
              </p>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => goToStep("type")}
              >
                ادامه
              </button>
            </>
          ) : (
            <>
              <div className="grid sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  className={`type-card text-right ${family === "yarane" ? "is-selected" : ""}`}
                  onClick={() => setFamily("yarane")}
                >
                  <div className="font-semibold">یارانه مراکز</div>
                </button>
                <button
                  type="button"
                  className={`type-card text-right ${family === "mostamari" ? "is-selected" : ""}`}
                  onClick={() => setFamily("mostamari")}
                >
                  <div className="font-semibold">مستمری</div>
                </button>
              </div>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={!family}
                onClick={() => {
                  if (family === "mostamari") {
                    router.push("/request/new?family=mostamari");
                    return;
                  }
                  setStep("type");
                }}
              >
                ادامه
              </button>
            </>
          )}
        </div>
      ) : null}

      {step === "type" ? (
        <div className="panel p-5 space-y-4">
          <h2 className="font-[family-name:var(--font-display)] text-2xl">
            یافتن کد محل تأمین اعتبار
          </h2>
          <div className="field max-w-xl">
            <label htmlFor="yrn-type">کد محل تأمین اعتبار</label>
            {priorStepsLocked || trId ? (
              <>
                <SupplyLockedLabel
                  selectedType={selectedType}
                  supplyLocationId={supplyLocationId}
                />
                <p className="text-[11px] text-[var(--ink-soft)] mt-2">
                  انتخاب‌های مراحل قبل قفل است و قابل تغییر نیست.
                </p>
              </>
            ) : (
              <SupplySelect
                id="yrn-type"
                value={supplyLocationId}
                onChange={setSupplyLocationId}
                docTypes={docTypes}
                extraTypes={extraTypes}
              />
            )}
          </div>
          {!priorStepsLocked && !trId && !docTypes.length && !extraTypes.length ? (
            <p className="text-sm text-[var(--bad)]">
              هیچ نوع تراکنشی برای حساب شما تعریف نشده — از ادمین در تنظیمات دسترسی بخواهید.
            </p>
          ) : null}
          {!priorStepsLocked && !trId && selectedType ? (
            <p className="text-sm text-[var(--ink-soft)] leading-7">
              {selectedType.titleFa}
              {!selectedType.fromDoc ? " · خارج از فهرست اصلی سند" : ""}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setStep("family")}
              disabled={!!trId || priorStepsLocked}
            >
              قبلی
            </button>
            <button
              type="button"
              className={trId ? "btn btn-ghost" : "btn btn-primary"}
              disabled={
                supplyLocationId === "" ||
                busy ||
                (!trId && (!labOk || !canCreate || !date))
              }
              onClick={() => {
                if (selectedType) {
                  setTitle(defaultYaraneTxnTitle(selectedType.shortFa, date));
                }
                setPriorStepsLocked(true);
                if (trId) {
                  goToStep("sayahMatch");
                  return;
                }
                void createTxn();
              }}
            >
              {busy && !trId ? <LoadingSpinner size="sm" inline /> : null}
              {trId ? "ادامه" : "ثبت تراکنش و ادامه"}
            </button>
          </div>
        </div>
      ) : null}

      {step === "sayahMatch" && trId ? (
        <SayahMatchPanel
          scope="yarane-center"
          trId={trId}
          supplyLocationId={
            supplyLocationId === "" ? null : Number(supplyLocationId)
          }
          isAdmin={isAdmin}
          busy={busy}
          onBusy={setSayahBusy}
          onError={setError}
          gateOk={sayahGateOk || sayahSkipped}
          onGateChange={(ok) => {
            setSayahGateOk(ok);
            if (ok) setSayahSkipped(false);
          }}
          checked={sayahChecked}
          onCheckedChange={setSayahChecked}
          onPrev={() => setStep("type")}
          onNext={() => {
            if (!sayahGateOk && !sayahSkipped) {
              setError(
                "تطبیق شبا هنوز تایید نشده — «اجرای تطبیق سیاح» یا «رد کردن» را بزنید، سپس ادامه دهید",
              );
              setMsg(null);
              return;
            }
            setError(null);
            setMsg(
              sayahSkipped && !sayahGateOk
                ? "مرحله سیاح رد شد — ورود به گزارش پیش‌نویس"
                : "تطبیق شبا تایید شد — ورود به گزارش پیش‌نویس",
            );
            goToStep("report");
          }}
          nextDisabled={false}
          nextLabel="ادامه به گزارش"
          hint={
            <>
              قبل از محاسبه پیش‌نویس، شبا و شناسه ملی/حقوقی مراکز مرتبط با این تراکنش یارانه
              در سیاح بانک مرکزی تطبیق می‌شود (<span dir="ltr">Center.IBN</span> +{" "}
              <span dir="ltr">NationalId</span>).
            </>
          }
          besideSayah={
            !sayahGateOk ? (
              <button
                type="button"
                className="btn btn-ghost"
                disabled={busy || sayahBusy}
                onClick={() => {
                  setSayahSkipped(true);
                  setSayahChecked(true);
                  setError(null);
                  setMsg(
                    "مرحله سیاح رد شد — می‌توانید «ادامه به گزارش» را بزنید",
                  );
                }}
              >
                رد کردن
              </button>
            ) : null
          }
        />
      ) : null}

      {step === "report" ? (
        <div className="panel p-5 space-y-4">
          <h2 className="font-[family-name:var(--font-display)] text-2xl">گزارش پیش‌نویس</h2>
          <p className="text-sm text-[var(--ink-soft)] leading-7">
            محاسبه پیش‌نویس و خلاصهٔ یارانه (تعداد، مبلغ، محل تأمین). در صورت نیاز جزئیات
            مغایرت شبا را ببینید — تطبیق اصلی در مرحله سیاح انجام شده است.
          </p>
          {calcDraft ? (
            <p className="text-sm text-[var(--ink-soft)] leading-7 rounded-xl border border-[var(--line)] bg-[var(--paper)] px-3 py-2">
              حالت پیش‌نویس فعال است
              {paySource === "draft"
                ? " — ردیف‌ها در Draft تا «تایید محاسبات» نگه داشته می‌شوند."
                : paySource === "live"
                  ? " — این تراکنش از قبل ردیف live دارد؛ محاسبه مجدد بدون نوشتن (dry-run) است."
                  : " — محاسبه در جدول پیش‌نویس نوشته می‌شود و با تایید محاسبات به جدول اصلی می‌رود."}
            </p>
          ) : null}
          <div className="grid sm:grid-cols-3 gap-3">
            <div className="rounded-xl border border-[var(--line)] p-3">
              <div className="text-xs text-[var(--ink-soft)]">کد محل تأمین اعتبار</div>
              <div className="font-semibold mt-1 text-sm leading-6">
                {selectedType
                  ? `#${selectedType.supplyLocationId} · ${selectedType.shortFa}`
                  : supplyLocationId !== ""
                    ? `#${supplyLocationId}`
                    : "—"}
              </div>
            </div>
            <div className="rounded-xl border border-[var(--line)] p-3">
              <div className="text-xs text-[var(--ink-soft)]">تعداد ردیف محاسبه</div>
              <div className="font-semibold mt-1 text-lg">
                {payedRows.toLocaleString("fa-IR")}
              </div>
            </div>
            <div className="rounded-xl border border-[var(--line)] p-3">
              <div className="text-xs text-[var(--ink-soft)]">جمع یارانه</div>
              <div className="font-semibold mt-1 text-lg">
                {subsidySum.toLocaleString("fa-IR")}
              </div>
            </div>
          </div>
          {supplyLocationId === "" ? (
            <div className="space-y-2">
              <p className="text-sm text-[var(--bad)]">
                کد محل تأمین برای این تراکنش بازیابی نشد — دوباره انتخاب کنید.
              </p>
              <SupplySelect
                id="yrn-calc-supply"
                value={supplyLocationId}
                onChange={(v) => {
                  setSupplyLocationId(v);
                  if (v !== "" && trId) {
                    router.replace(`/request/new?trId=${trId}&type=${v}`);
                  }
                }}
                docTypes={docTypes}
                extraTypes={extraTypes}
              />
            </div>
          ) : null}
          {!labOk ||
          supplyLocationId === "" ||
          (!sayahGateOk && !sayahSkipped) ? (
            <div className="rounded-xl bg-[#fff1db] text-[#a15c00] px-4 py-3 text-sm space-y-1">
              <div className="font-semibold">محاسبه هنوز فعال نیست:</div>
              <ul className="list-disc pr-5 space-y-1">
                {!labOk ? (
                  <li>
                    دیتابیس فعال فقط خواندنی است — در تنظیمات، تولید (155) با نوشتن
                    یا آزمایشی را انتخاب کنید.
                  </li>
                ) : null}
                {supplyLocationId === "" ? (
                  <li>کد محل تأمین اعتبار مشخص نیست.</li>
                ) : null}
                {!sayahGateOk && !sayahSkipped ? (
                  <li>
                    تطبیق شبا (سیاح) هنوز سبز نشده — به مرحله قبل برگردید، سیاح را
                    اجرا کنید یا «رد کردن» بزنید.
                  </li>
                ) : null}
              </ul>
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => goToStep("sayahMatch")}
            >
              قبلی
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={
                busy ||
                !labOk ||
                !trId ||
                supplyLocationId === "" ||
                (!sayahGateOk && !sayahSkipped)
              }
              title={
                !sayahGateOk && !sayahSkipped
                  ? "ابتدا تطبیق شبا را کامل کنید یا رد کنید"
                  : supplyLocationId === ""
                    ? "کد محل تأمین لازم است"
                    : labOk
                      ? "اجرای CalculateMarakezYarane روی دیتابیس فعال"
                      : "هدف فعلی فقط خواندنی است"
              }
              onClick={runCalculate}
            >
              {busy && !checkShowDeviations ? (
                <LoadingSpinner size="sm" inline />
              ) : null}
              {payedRows > 0 ? "اجرای مجدد محاسبه" : "اجرای محاسبه"}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={busy}
              onClick={() => {
                setCheckShowDeviations(false);
                void loadReviewSummary();
              }}
            >
              بروزرسانی خلاصه
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={busy}
              title={
                payedRows <= 0 && !key2
                  ? "ابتدا محاسبه را اجرا کنید"
                  : "فاقد شبا + عدم تطبیق سیاح"
              }
              onClick={() =>
                void loadShebaDeviations(1, "report", { refreshSayah: false })
              }
            >
              {busy && checkShowDeviations ? (
                <LoadingSpinner size="sm" inline />
              ) : null}
              مغایرت شبا
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={busy || (payedRows <= 0 && !key2)}
              onClick={() => goToStep("payList")}
            >
              ادامه
            </button>
          </div>
          {checkDevMsg ? (
            <div className="rounded-xl bg-[#fff8e6] text-[#8a6d1d] px-4 py-3 text-sm">
              {checkDevMsg}
            </div>
          ) : null}
          {checkShowDeviations ? (
            <FaDataTable
              columns={checkDevCols}
              columnTitles={{
                FirstName: "نام",
                LastName: "نام خانوادگی",
                NID: "کد ملی",
                Center: "مرکز",
                Account: "حساب",
                NationalId: "شناسه مرکز",
                ibn: "شبا",
                sayahDeviation: "مغایرت شبا",
              }}
              rows={checkDevRows}
              empty="مغایرتی یافت نشد"
              page={checkDevPage}
              totalPages={checkDevTotalPages}
              total={checkDevTotal}
              loading={busy}
              onPageChange={(p) => {
                void loadShebaDeviations(p, "report");
              }}
            />
          ) : (
            <p className="text-xs text-[var(--ink-soft)]">
              جدول کامل محاسبه اینجا نشان داده نمی‌شود. برای مغایرت‌ها دکمهٔ «مغایرت
              شبا» را بزنید.
            </p>
          )}
        </div>
      ) : null}

      {step === "payList" ? (
        <div className="panel p-5 space-y-4">
          <h2 className="font-[family-name:var(--font-display)] text-2xl">
            تایید محاسبات
          </h2>
          <p className="text-sm text-[var(--ink-soft)] leading-7">
            لیست افراد محاسبه‌شده را بررسی کنید. با «تایید محاسبات»، پیش‌نویس به جدول اصلی
            ارتقا می‌یابد (مثل مستمری) و سپس می‌توانید دیسکت را بگیرید.
          </p>
          {isAdmin ? txnDoneStatus : null}
          {approved ? (
            <p className="rounded-xl bg-[#e8f4ee] text-[#1f7a4d] px-4 py-3 text-sm">
              محاسبات تایید شد
              {key2 ? (
                <>
                  {" "}
                  — فایل لیست: <span dir="ltr">{key2}</span>
                </>
              ) : null}
              . پیش‌نویس به جدول اصلی منتقل شده است.
            </p>
          ) : calcDraft && paySource === "draft" ? (
            <p className="rounded-xl border border-[var(--line)] bg-[var(--paper)] px-3 py-2 text-sm text-[var(--ink-soft)]">
              هنوز پیش‌نویس است — تا قبل از تایید فقط در Draft است.
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-ghost" onClick={() => setStep("report")}>
              قبلی
            </button>
            <button
              type="button"
              className={`btn ${listActionActive === "refresh" ? "btn-primary" : "btn-ghost"}`}
              disabled={busy || !trId || (payedRows <= 0 && !key2)}
              onClick={() => {
                setListActionActive("refresh");
                setListPage(1);
                void loadPersonList(1);
              }}
            >
              بروزرسانی لیست
            </button>
            <button
              type="button"
              className={`btn ${listActionActive === "deviations" ? "btn-primary" : "btn-ghost"}`}
              disabled={busy || !trId}
              title={
                payedRows <= 0 && !key2
                  ? "ابتدا محاسبه را اجرا کنید"
                  : "فاقد شبا + عدم تطبیق سیاح با شرح مغایرت"
              }
              onClick={() => {
                setListActionActive("deviations");
                setListPage(1);
                void loadShebaDeviations(1, "payList", { refreshSayah: false });
              }}
            >
              مغایرت شبا
            </button>
            {!approved ? (
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy || !trId || payedRows <= 0 || !canApproveAccess}
                title="ارتقا Draft → PayedMakeOvers و ثبت تایید"
                onClick={() => {
                  setListActionActive(null);
                  void approve();
                }}
              >
                {busy ? <LoadingSpinner size="sm" inline /> : null}
                تایید محاسبات
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setListActionActive(null);
                  goToStep("diskette");
                }}
              >
                ادامه به دیسکت
              </button>
            )}
            <button
              type="button"
              className="btn btn-ghost text-[var(--bad)]"
              disabled={busy || !trId || !labOk}
              title="پاک کردن Key2/Key3، حذف محاسبه و حذف هدر"
              onClick={() => void cancelTxn()}
            >
              {busy ? <LoadingSpinner size="sm" inline /> : null}
              لغو تراکنش
            </button>
          </div>
          {listIbnScope === "deviations" && listLoaded ? (
            <p className="text-xs text-[var(--ink-soft)]">
              فیلتر فعال: مغایرت شبا
              {listTotal > 0
                ? ` · ${listTotal.toLocaleString("fa-IR")} ردیف`
                : ""}
              {" · "}
              <button
                type="button"
                className="text-[var(--brand)] underline"
                disabled={busy}
                onClick={() => {
                  setListActionActive("refresh");
                  setListPage(1);
                  void loadPersonList(1);
                }}
              >
                نمایش همه
              </button>
            </p>
          ) : null}
          {listLoaded || busy ? (
            <FaDataTable
              columns={listCols}
              columnTitles={{
                FirstName: "نام",
                LastName: "نام خانوادگی",
                NID: "کد ملی",
                Center: "مرکز",
                Account: "حساب",
                NationalId: "شناسه مرکز",
                ibn: "شبا",
                sayahDeviation: "مغایرت شبا",
              }}
              rows={listRows}
              empty={
                busy
                  ? "…"
                  : listIbnScope === "deviations"
                    ? "مغایرت شبایی یافت نشد"
                    : "ردیفی نیست"
              }
              page={listPage}
              totalPages={listTotalPages}
              total={listTotal}
              loading={busy}
              onPageChange={(p) => {
                setListPage(p);
                if (listIbnScope === "deviations") {
                  void loadShebaDeviations(p, "payList");
                } else {
                  void loadPersonList(p);
                }
              }}
            />
          ) : (
            <p className="text-xs text-[var(--ink-soft)]">
              هنوز لیستی بارگذاری نشده — «بروزرسانی لیست» یا «مغایرت شبا» را بزنید.
            </p>
          )}
        </div>
      ) : null}

      {exportModalOpen ? (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="yarane-export-title"
          onClick={() => !exportBusy && setExportModalOpen(false)}
        >
          <div
            className="panel w-full max-w-lg p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3
                  id="yarane-export-title"
                  className="font-[family-name:var(--font-display)] text-xl"
                >
                  دانلود دیسکت یارانه
                </h3>
                <p className="text-xs text-[var(--ink-soft)] mt-1">
                  تراکنش #{trId}
                  {listTotal > 0
                    ? ` · حدود ${listTotal.toLocaleString("fa-IR")} ردیف`
                    : payedRows > 0
                      ? ` · حدود ${payedRows.toLocaleString("fa-IR")} ردیف`
                      : ""}
                </p>
              </div>
              <button
                type="button"
                className="btn btn-ghost text-sm"
                disabled={exportBusy}
                onClick={() => setExportModalOpen(false)}
              >
                بستن
              </button>
            </div>

            <div className="rounded-xl border border-[var(--line)] bg-[var(--paper)] p-3 text-xs space-y-1.5">
              <p className="leading-6">{exportAdvice.reasonFa}</p>
              <p className="text-[var(--ink-soft)]">
                پیشنهاد:{" "}
                <strong>
                  {YARANE_EXPORT_FORMATS.find(
                    (f) => f.id === exportAdvice.format,
                  )?.labelFa || exportAdvice.format}
                </strong>
                {" · "}
                زمان تقریبی: {exportAdvice.etaFa}
              </p>
              <p className="text-[var(--ink-soft)] leading-5">
                {exportAdvice.waitTipFa}
              </p>
              <button
                type="button"
                className="btn btn-ghost text-xs"
                onClick={() => setExportFormat(exportAdvice.format)}
              >
                اعمال پیشنهاد قالب
              </button>
            </div>

            <fieldset className="space-y-2">
              <legend className="text-sm font-semibold">قالب فایل</legend>
              {YARANE_EXPORT_FORMATS.map((f) => {
                const suggested = f.id === exportAdvice.format;
                return (
                  <label
                    key={f.id}
                    className={`flex gap-2 items-start rounded-xl border px-3 py-2 cursor-pointer ${
                      exportFormat === f.id
                        ? "border-[var(--brand)] bg-white"
                        : "border-[var(--line)]"
                    }`}
                  >
                    <input
                      type="radio"
                      name="yarane-export-format"
                      className="mt-1"
                      checked={exportFormat === f.id}
                      onChange={() => setExportFormat(f.id)}
                    />
                    <span className="text-sm leading-6">
                      <span className="font-semibold">
                        {f.labelFa}
                        {suggested ? " · پیشنهادی" : ""}
                      </span>
                      <br />
                      <span className="text-xs text-[var(--ink-soft)]">
                        {f.hintFa}
                      </span>
                    </span>
                  </label>
                );
              })}
            </fieldset>

            <div className="space-y-2">
              <p className="font-semibold text-sm">دانلود بر اساس شبا (مرکز)</p>
              <div className="grid gap-2">
                {MOSTAMARI_EXPORT_IBN_SCOPES.map((scope) => (
                  <button
                    key={scope.id}
                    type="button"
                    className="btn btn-primary w-full justify-center"
                    disabled={exportBusy || !canDownloadDiskette}
                    title={scope.hintFa}
                    onClick={() =>
                      startDisketteDownload(exportFormat, scope.id)
                    }
                  >
                    {exportBusy ? <LoadingSpinner size="sm" inline /> : null}
                    {scope.labelFa}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {step === "diskette" ? (
        <div className="panel p-5 space-y-4">
          <h2 className="font-[family-name:var(--font-display)] text-2xl">دیسکت بانک</h2>
          <p className="text-sm text-[var(--ink-soft)] leading-7">
            دانلود دیسکت یارانه برای این تراکنش. پس از دانلود می‌توانید به مرحله مالی بروید.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => goToStep("payList")}
            >
              قبلی
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!canDownloadDiskette || exportBusy}
              onClick={openExportModal}
            >
              {exportBusy ? <LoadingSpinner size="sm" inline /> : null}
              دانلود دیسکت
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => goToStep("financial")}
            >
              ادامه به مالی
            </button>
          </div>
        </div>
      ) : null}

      {step === "financial" ? (
        <div className="panel p-5 space-y-4">
          <h2 className="font-[family-name:var(--font-display)] text-2xl">مالی</h2>
          <p className="text-sm text-[var(--ink-soft)] leading-7">
            خروجی سند مالی یارانه بر اساس قالب مراکز / فرزندان برای اعلام به امور مالی.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => goToStep("diskette")}
            >
              قبلی
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!trId || exportBusy || payedRows <= 0}
              onClick={() => {
                if (!trId) return;
                setExportBusy(true);
                const url = `/api/wizard/yarane/export?trId=${trId}&format=financial-doc&ibn=all`;
                const a = document.createElement("a");
                a.href = url;
                a.rel = "noopener";
                document.body.appendChild(a);
                a.click();
                a.remove();
                window.setTimeout(() => setExportBusy(false), 2000);
              }}
            >
              {exportBusy ? <LoadingSpinner size="sm" inline /> : null}
              دانلود سند مالی
            </button>
            <Link href="/" className="btn btn-ghost">
              بازگشت به فهرست
            </Link>
          </div>
        </div>
      ) : null}
      </>
      )}

    </div>
  );
}
