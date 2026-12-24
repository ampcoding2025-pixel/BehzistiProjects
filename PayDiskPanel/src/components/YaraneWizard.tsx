"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FaDataTable } from "@/components/FaDataTable";
import { TablePager } from "@/components/TablePager";
import { LoadingBlock, LoadingSpinner } from "@/components/LoadingSpinner";
import { PersianDatePicker } from "@/components/PersianDatePicker";
import { formatShamsiDisplay, isoToShamsi } from "@/lib/shamsi";
import { YaraneShebaReviewPanel } from "@/components/YaraneShebaReviewPanel";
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
  MOSTAMARI_EXPORT_NATION_SCOPES,
  suggestMostamariExport,
  type MostamariExportIbnScope,
  type MostamariExportNationScope,
} from "@/lib/mostamari/export-formats";
import {
  YARANE_EXPORT_FORMATS,
  type YaraneExportFormat,
} from "@/lib/yarane/export-formats";
import { YaraneCenterReportTable } from "@/components/YaraneCenterReportTable";
import { MohebReturnStep } from "@/components/MohebReturnStep";
import { rememberWizardStep } from "@/lib/wizard/resume-step";
import type { YaraneCenterReportResult } from "@/lib/lab/yarane-center-report";
import { UiSelect } from "@/components/UiSelect";
import { DiskettePartitionDialog } from "@/components/DiskettePartitionDialog";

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

function supplySelectOptions(docTypes: YaraneDocType[], extraTypes: YaraneDocType[]) {
  return [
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
}

function SupplySelect({
  id,
  value,
  onChange,
  docTypes,
  extraTypes,
  disabled,
  multiple,
}: {
  id: string;
  value: number | "";
  onChange: (v: number | "") => void;
  docTypes: YaraneDocType[];
  extraTypes: YaraneDocType[];
  disabled?: boolean;
  multiple?: false;
} | {
  id: string;
  value: number[];
  onChange: (v: number[]) => void;
  docTypes: YaraneDocType[];
  extraTypes: YaraneDocType[];
  disabled?: boolean;
  multiple: true;
}) {
  const options = supplySelectOptions(docTypes, extraTypes);
  if (multiple) {
    return (
      <UiSelect
        id={id}
        multiple
        searchable={!disabled}
        searchPlaceholder="جستجوی کد یا عنوان…"
        placeholder="یک یا چند محل تأمین را انتخاب کنید…"
        value={value.map(String)}
        options={options}
        disabled={disabled}
        onChange={(vals) => {
          if (disabled) return;
          onChange(
            vals
              .map(Number)
              .filter((n) => Number.isFinite(n) && n > 0),
          );
        }}
      />
    );
  }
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
  const calcAbort = useRef<AbortController | null>(null);
  const [family, setFamily] = useState<Family>(null);
  const [supplyLocationId, setSupplyLocationId] = useState<number | "">(
    () => (urlType && urlType > 0 ? urlType : ""),
  );
  /** Multi-select on create (one txn, several supplies in draft calc). */
  const [selectedSupplyIds, setSelectedSupplyIds] = useState<number[]>(() =>
    urlType && urlType > 0 ? [urlType] : [],
  );
  const [createConfirmOpen, setCreateConfirmOpen] = useState(false);
  const [supplyBreakdown, setSupplyBreakdown] = useState<
    Array<{ Id: number; Title: string; cnt: number; subsidySum: number }>
  >([]);
  const [centerReport, setCenterReport] =
    useState<YaraneCenterReportResult | null>(null);
  /** After leaving «محل تأمین»، supply (and family) stay read-only. */
  const [priorStepsLocked, setPriorStepsLocked] = useState(
    () => !!(urlTrId || (urlType && urlType > 0)),
  );
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(todayIso());
  const [trId, setTrId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  /** Separate from review/calc busy so cancel btn doesn't spin on «بروزرسانی خلاصه». */
  const [cancelBusy, setCancelBusy] = useState(false);
  const [loadingTxn, setLoadingTxn] = useState(!!urlTrId);
  const txnOpened = useRef(false);

  useEffect(() => {
    if (loadingTxn || !txnOpened.current) return;
    if (trId && step !== "family" && step !== "type") {
      rememberWizardStep("yarane", trId, step);
    }
  }, [trId, step, loadingTxn]);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [labOk, setLabOk] = useState(false);
  const [db, setDb] = useState("");
  const [payedRows, setPayedRows] = useState(0);
  const [centerCount, setCenterCount] = useState(0);
  const [overlapCenterCount, setOverlapCenterCount] = useState(0);
  const [supplyCount, setSupplyCount] = useState(0);
  const [subsidySum, setSubsidySum] = useState(0);
  const [deadCount, setDeadCount] = useState(0);
  const [deadSubsidySum, setDeadSubsidySum] = useState(0);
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
  const [mohebMismatchCount, setMohebMismatchCount] = useState<number | null>(null);
  /** all | deviations — list filter */
  const [listIbnScope, setListIbnScope] = useState<"all" | "deviations">("all");
  const [exportFormat, setExportFormat] =
    useState<YaraneExportFormat>("csv-excel");
  const [exportBusy, setExportBusy] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [approved, setApproved] = useState(false);
  const [zihesabApproved, setZihesabApproved] = useState(false);
  const [zihesabRows, setZihesabRows] = useState<Array<{
    returnId?: number | null;
    supplyOrCenter?: string;
    centerId?: string;
    sheba?: string;
    money?: number | null;
    errorText?: string;
    resolveNote?: string;
    decisionStatus?: string;
  }>>([]);
  const [zihesabSummary, setZihesabSummary] = useState<{
    excludedRows: number;
    excludedMoney: number;
    payableRows: number;
    payableMoney: number;
    sayahFixedPayableMoney?: number;
    sayahFixedCenters?: number;
    sayahPrevented?: number;
    sayahPotential?: number;
    sayahReduction?: number;
  } | null>(null);
  const [zihesabPage, setZihesabPage] = useState(1);
  const [zihesabOwners, setZihesabOwners] = useState("");
  const [zihesabOwnerContacts, setZihesabOwnerContacts] = useState("");
  const [writtenToMain, setWrittenToMain] = useState(false);
  const [key2, setKey2] = useState<string | null>(null);
  const [key3, setKey3] = useState<string | null>(null);
  const [docTypes, setDocTypes] = useState<YaraneDocType[]>([]);
  const [extraTypes, setExtraTypes] = useState<YaraneDocType[]>([]);
  const [canCreate, setCanCreate] = useState(true);
  const [canApproveAccess, setCanApproveAccess] = useState(true);
  /** ACL: تنظیمات دسترسی → دانلود دیسکت */
  const [canDownloadDisketteAccess, setCanDownloadDisketteAccess] =
    useState(true);
  /** ACL: تنظیمات دسترسی → دانلود پیش‌نویس */
  const [canDownloadDraftAccess, setCanDownloadDraftAccess] = useState(false);
  /** Export modal: live diskette vs draft table */
  const [exportFromDraft, setExportFromDraft] = useState(false);
  /** Same nationality filter as mostamari diskette dialog */
  const [exportNationScope, setExportNationScope] =
    useState<MostamariExportNationScope>("all");
  const [exportPartSize, setExportPartSize] = useState(19500);
  const [exportPartitionOpen, setExportPartitionOpen] = useState(false);
  const [exportRows, setExportRows] = useState(0);
  const [pendingExport, setPendingExport] = useState<{
    format: YaraneExportFormat;
    ibnScope: MostamariExportIbnScope;
    draft?: boolean;
    nationScope?: MostamariExportNationScope;
  } | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  /** ACL: تنظیمات دسترسی → لغو پیش‌نویس. After main-table write, admin only. */
  const [canCancelAccess, setCanCancelAccess] = useState(false);
  const [scheduleBlock, setScheduleBlock] = useState<string | null>(null);
  /** null = unrestricted; [] = none; number[] = granted یارانه supplies */
  const [allowedSupplyIds, setAllowedSupplyIds] = useState<number[] | null>(null);
  const [allowedMostamariIds, setAllowedMostamariIds] = useState<string[] | null>(
    null,
  );
  const [calcDraft, setCalcDraft] = useState(false);
  const [paySource, setPaySource] = useState<"live" | "draft" | "none">("none");
  const [sayahChecked, setSayahChecked] = useState(false);
  const [sayahGateOk, setSayahGateOk] = useState(false);
  const [preprocessSaved, setPreprocessSaved] = useState(false);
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
  const [overlapOpen, setOverlapOpen] = useState(false);
  const [overlapRows, setOverlapRows] = useState<Record<string, unknown>[]>([]);
  const [overlapMsg, setOverlapMsg] = useState<string | null>(null);
  const [overlapPage, setOverlapPage] = useState(1);
  const [overlapPageSize, setOverlapPageSize] = useState(10);
  const [overlapTotalPages, setOverlapTotalPages] = useState(1);
  const [overlapTotal, setOverlapTotal] = useState(0);
  const [overlapPeopleTotal, setOverlapPeopleTotal] = useState(0);
  const [overlapExpanded, setOverlapExpanded] = useState<number | null>(null);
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

  const selectedTypes = useMemo(() => {
    const ids =
      selectedSupplyIds.length > 0
        ? selectedSupplyIds
        : supplyLocationId !== ""
          ? [Number(supplyLocationId)]
          : [];
    return ids
      .map(
        (id) =>
          docTypes.find((t) => t.supplyLocationId === id) ||
          extraTypes.find((t) => t.supplyLocationId === id) ||
          getYaraneDocType(id),
      )
      .filter((t): t is YaraneDocType => !!t);
  }, [selectedSupplyIds, supplyLocationId, docTypes, extraTypes]);

  const calcSupplyIds = useMemo(() => {
    if (selectedSupplyIds.length > 0) return selectedSupplyIds;
    if (supplyLocationId !== "") return [Number(supplyLocationId)];
    return [];
  }, [selectedSupplyIds, supplyLocationId]);

  const idx = stepIndex(step);

  function shamsiLabel(iso: string) {
    const s = isoToShamsi(iso);
    if (!s) return iso;
    return formatShamsiDisplay(s.jy, s.jm, s.jd);
  }
  const canShowCancel =
    !!trId &&
    labOk &&
    (isAdmin || (!(approved || writtenToMain) && canCancelAccess));

  useEffect(() => {
    if (urlTrId || trId || selectedSupplyIds.length === 0) {
      setScheduleBlock(null);
      return;
    }
    let cancelled = false;
    const ids = selectedSupplyIds.join(",");
    (async () => {
      try {
        const res = await fetch(
          `/api/wizard/yarane?action=schedule&supplyIds=${encodeURIComponent(ids)}`,
        );
        const data = await res.json();
        if (cancelled) return;
        const blocked = Array.isArray(data.rows)
          ? data.rows.filter(
              (row: { canCreateToday?: boolean; nextStartDate?: string | null }) =>
                row.canCreateToday === false && row.nextStartDate,
            )
          : [];
        if (!blocked.length) {
          setScheduleBlock(null);
          return;
        }
        setScheduleBlock(
          blocked
            .map(
              (row: {
                supplyLocationId: number;
                nextStartDate: string;
                lastTrId: number | null;
              }) =>
                `#${row.supplyLocationId} از ${shamsiLabel(row.nextStartDate)} (آخرین #${row.lastTrId})`,
            )
            .join("؛ "),
        );
      } catch {
        if (!cancelled) setScheduleBlock(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [urlTrId, trId, selectedSupplyIds]);

  async function restoreShebaReview(id: number) {
    try {
      const [preRes, sayahRes] = await Promise.all([
        fetch("/api/sayah/preprocess", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "load", trId: id }),
        }),
        fetch("/api/sayah/review", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "load", trId: id }),
        }),
      ]);
      const pre = await preRes.json().catch(() => null);
      const sayah = await sayahRes.json().catch(() => null);
      if (pre?.ok && pre.saved) setPreprocessSaved(true);
      if (sayah?.ok && sayah.preprocessSaved) setPreprocessSaved(true);
      if (sayah?.ok && sayah.saved) {
        setSayahChecked(true);
        setSayahGateOk(!!sayah.gateOk);
      }
    } catch {
      /* saved review flags stay unset until the step reloads them */
    }
  }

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
        setCanDownloadDisketteAccess(data.access.canDownloadDiskette !== false);
        setCanDownloadDraftAccess(!!data.access.canDownloadDraft);
        setIsAdmin(data.access.role === "admin");
        setCanCancelAccess(!!data.access.canCancel);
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
        // URL type wins when API invents junk (e.g. fuzzy → HQ #102 «یارانه»).
        // After calc, known API supply from pay rows is authoritative.
        const apiKnown = fromApi > 0 && !!getYaraneDocType(fromApi);
        const urlKnown = fromUrl > 0 && !!getYaraneDocType(fromUrl);
        const hasPay =
          Number(t.payedRows || 0) > 0 ||
          t.paySource === "draft" ||
          t.paySource === "live";
        let nextSupply =
          hasPay && fromApi > 0
            ? fromApi
            : urlKnown
              ? fromUrl
              : apiKnown
                ? fromApi
                : 0;
        // Drop unknown pre-calc ids (102) so the user must re-pick a catalog type.
        if (!hasPay && nextSupply > 0 && !getYaraneDocType(nextSupply)) {
          nextSupply = urlKnown ? fromUrl : 0;
        }
        if (nextSupply > 0) {
          setSupplyLocationId(nextSupply);
          const multiIds = Array.isArray(t.supplyLocationIds)
            ? (t.supplyLocationIds as unknown[])
                .map(Number)
                .filter((n) => Number.isFinite(n) && n > 0)
            : [];
          setSelectedSupplyIds(
            multiIds.length > 0 ? multiIds : [nextSupply],
          );
          setPriorStepsLocked(!!getYaraneDocType(nextSupply) && hasPay);
          const want = `/request/new?trId=${Number(t.trId)}&type=${nextSupply}`;
          if (
            typeof window !== "undefined" &&
            `${window.location.pathname}${window.location.search}` !== want
          ) {
            router.replace(want);
          }
        } else {
          setSupplyLocationId("");
          setSelectedSupplyIds([]);
          setPriorStepsLocked(false);
        }
      }
      setPayedRows(Number(t.payedRows || 0));
      setPreprocessSaved(false);
      setSayahChecked(false);
      setSayahGateOk(false);
      void restoreShebaReview(Number(t.trId));
      setSupplyCount(Number(t.supplyCount || 0));
      setSubsidySum(Number(t.subsidySum || 0));
      setDeadCount(Number(t.deadCount || 0));
      setDeadSubsidySum(Number(t.deadSubsidySum || 0));
      setSupplyBreakdown([]);
      setCenterReport(null);
      setSampleRows(t.sampleRows || []);
      setSamplePage(Number(t.samplePage || 1));
      setSampleTotalPages(Number(t.sampleTotalPages || 1));
      setSampleTotal(Number(t.sampleTotal || t.payedRows || 0));
      setKey2(t.key2 != null ? String(t.key2) : null);
      setKey3(t.key3 != null ? String(t.key3) : null);
      setApproved(!!t.approved);
      setZihesabApproved(!!t.zihesabApproved);
      setWrittenToMain(!!t.writtenToMain || String(t.paySource || "") === "live");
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
        const next = normalizeWizardStep(String(t.step || "shebaPreprocess"));
        setStep(next);
        txnOpened.current = true;
        if (next === "report" || next === "moheb") {
          const loadedId = Number(t.trId);
          void loadReviewSummary(loadedId);
          const supplyId = Number(t.supplyLocationId || urlType || 0);
          if (supplyId === 2) void loadMostamariOverlap(1, 10, loadedId);
        }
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
    setSelectedSupplyIds([]);
    setSupplyBreakdown([]);
    setCenterReport(null);
    setCreateConfirmOpen(false);
    setPriorStepsLocked(false);
    setTitle("");
    setDate(todayIso());
    setTrId(null);
    setPayedRows(0);
    setCenterCount(0);
    setOverlapCenterCount(0);
    setSupplyCount(0);
    setSubsidySum(0);
    setDeadCount(0);
    setDeadSubsidySum(0);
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
    setExportFromDraft(false);
    setExportNationScope("all");
    setApproved(false);
    setZihesabApproved(false);
    setWrittenToMain(false);
    setKey2(null);
    setKey3(null);
    setCompareResult(null);
    setCompareOpen(false);
    setCompareError(null);
    setPaySource("none");
    setSayahChecked(false);
    setSayahGateOk(false);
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
        setCanDownloadDisketteAccess(d.access.canDownloadDiskette !== false);
        setCanDownloadDraftAccess(!!d.access.canDownloadDraft);
        setIsAdmin(d.access.role === "admin");
        setCanCancelAccess(!!d.access.canCancel);
        if ("allowedSupplyIds" in d.access) {
          setAllowedSupplyIds(
            d.access.allowedSupplyIds == null
              ? null
              : (d.access.allowedSupplyIds as number[]),
          );
        }
        if ("allowedMostamariIds" in d.access) {
          setAllowedMostamariIds(
            d.access.allowedMostamariIds == null
              ? null
              : (d.access.allowedMostamariIds as string[]),
          );
        }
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

  useEffect(() => {
    if (step !== "finalApprove" || !trId) return;
    void loadPersonList(1, true);
    void (async () => {
      try {
        const res = await fetch(
          `/api/wizard/moheb-return?family=yarane&trId=${trId}&summary=0`,
        );
        const data = await res.json().catch(() => ({}));
        setMohebMismatchCount(
          res.ok && data.ok ? Number(data.labeledCount || 0) : 0,
        );
      } catch {
        setMohebMismatchCount(0);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load the post-Moheb pay list only on that step
  }, [step, trId]);

  useEffect(() => {
    if (step !== "zihesab" || !trId) return;
    let cancelled = false;
    void (async () => {
      try {
        const [res, ownerRes] = await Promise.all([
          fetch(`/api/wizard/moheb-return?family=yarane&trId=${trId}`),
          fetch(`/api/wizard/yarane?trId=${trId}&action=zihesab-owners`),
        ]);
        const data = await res.json().catch(() => ({}));
        const ownerData = await ownerRes.json().catch(() => ({}));
        if (cancelled) return;
        if (ownerRes.ok && ownerData.ok && Array.isArray(ownerData.owners)) {
          setZihesabOwners(ownerData.owners.filter(Boolean).join("، "));
          const contacts = Array.isArray(ownerData.contacts)
            ? ownerData.contacts.map((item: unknown) => String(item || "").trim()).filter(Boolean)
            : [];
          setZihesabOwnerContacts(contacts.join("، "));
        } else {
          setZihesabOwners("");
          setZihesabOwnerContacts("");
        }
        if (!res.ok || !data.ok) return;
        const rows = Array.isArray(data.rows) ? data.rows : [];
        setZihesabRows(rows.filter((row: { decisionStatus?: string }) => row.decisionStatus !== "approved"));
        setZihesabPage(1);
        if (data.paySummary && typeof data.paySummary === "object") {
          setZihesabSummary(data.paySummary);
        }
      } catch {
        if (!cancelled) setError("خواندن خلاصه ذی‌حساب ناموفق بود");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [step, trId]);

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
      setMsg(data.result?.message || data.message || "OK");
      return data;
    } catch {
      setError("خطای شبکه");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function createTxn(ids?: number[]) {
    const supplyIds =
      ids && ids.length
        ? ids
        : selectedSupplyIds.length
          ? selectedSupplyIds
          : selectedType
            ? [selectedType.supplyLocationId]
            : [];
    if (!supplyIds.length) return;
    const types = supplyIds
      .map((id) => getYaraneDocType(id))
      .filter((t): t is YaraneDocType => !!t);
    if (!types.length) return;
    const primary = types[0]!;
    const defaultTitle =
      title.trim() ||
      (types.length === 1
        ? defaultYaraneTxnTitle(primary.shortFa, date)
        : defaultYaraneTxnTitle(
            `چند محل تأمین (${types.length})`,
            date,
          ));
    // Compact multi ids so nvarchar(100) Description keeps all for reload.
    const description = (
      types.length === 1
        ? `#${primary.supplyLocationId} · ${primary.shortFa || primary.titleFa || ""}`
        : types.map((t) => `#${t.supplyLocationId}`).join(",")
    ).slice(0, 100);
    const data = await post("create", {
      title: defaultTitle,
      date,
      description,
      supplyLocationId: primary.supplyLocationId,
      supplyLocationIds: supplyIds,
    });
    if (!data) return;
    const newId = Number(data.result.trId);
    setTitle(defaultTitle);
    setTrId(newId);
    setSelectedSupplyIds(supplyIds);
    setSupplyLocationId(primary.supplyLocationId);
    setCreateConfirmOpen(false);
    setStep("shebaPreprocess");
    setMsg(
      types.length > 1
        ? `تراکنش #${newId} با ${types.length.toLocaleString("fa-IR")} محل تأمین ثبت شد`
        : `تراکنش #${newId} ثبت شد`,
    );
    router.replace(
      `/request/new?trId=${newId}&type=${primary.supplyLocationId}`,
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

  async function stopCalculate() {
    calcAbort.current?.abort();
    if (!trId) return;
    try {
      await fetch("/api/wizard/yarane", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cancel-calc", trId }),
      });
    } catch {
      /* the calculate request also ends when the SQL session is cancelled */
    }
    setBusy(false);
    setError("محاسبه متوقف شد");
  }

  async function runCalculate() {
    if (!trId || !calcSupplyIds.length) return;
    if (approved) {
      setError("پس از تایید نمی‌توان محاسبه را دوباره اجرا کرد.");
      return;
    }
    calcAbort.current?.abort();
    const ac = new AbortController();
    calcAbort.current = ac;
    setBusy(true);
    setError(null);
    setMsg(null);
    let data: Awaited<ReturnType<typeof post>> = null;
    try {
      const res = await fetch("/api/wizard/yarane", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: ac.signal,
        body: JSON.stringify({
          action: "calculate",
          trId,
          supplyLocationId: calcSupplyIds[0],
          supplyLocationIds: calcSupplyIds,
        }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) {
        setError(payload.message || "محاسبه ناموفق بود");
        return;
      }
      data = payload;
      setMsg(payload.result?.message || "OK");
    } catch (err) {
      if (ac.signal.aborted) {
        setError("محاسبه متوقف شد");
        return;
      }
      setError(err instanceof Error ? err.message : "خطای شبکه");
      return;
    } finally {
      if (calcAbort.current === ac) calcAbort.current = null;
      setBusy(false);
    }
    if (!data) return;
    const nextPayed = Number(data.result.payedRows || 0);
    setPayedRows(nextPayed);
    setSupplyCount(Number(data.result.supplyCount || 0));
    setCheckShowDeviations(false);
    setCheckDevRows([]);
    if (data.result?.dryRun) setPaySource("live");
    else if (data.result?.draft) setPaySource("draft");
    else if (nextPayed > 0) setPaySource("live");
    // Keep Sayah soft-pass — otherwise report/payList stepper jumps back to sayahMatch.
    setStep("report");
    await loadReviewSummary();
  }

  /** Aggregates only — do not load the full calculated sample table. */
  async function loadReviewSummary(id = trId) {
    if (!id) return;
    const data = await post("review", {
      trId: id,
      page: 1,
      pageSize: 10,
      includeSample: false,
    });
    if (!data) return;
    setPayedRows(Number(data.result.payedRows || 0));
    setCenterCount(Number(data.result.centerCount || 0));
    setOverlapCenterCount(Number(data.result.overlapCenterCount || 0));
    setSupplyCount(Number(data.result.supplyCount || 0));
    setSubsidySum(Number(data.result.subsidySum || 0));
    setDeadCount(Number(data.result.deadCount || 0));
    setDeadSubsidySum(Number(data.result.deadSubsidySum || 0));
    const supplies = Array.isArray(data.result.supplies)
      ? (data.result.supplies as Array<Record<string, unknown>>)
      : [];
    setSupplyBreakdown(
      supplies.map((r) => ({
        Id: Number(r.Id || 0),
        Title: String(r.Title || ""),
        cnt: Number(r.cnt || 0),
        subsidySum: Number(r.subsidySum || 0),
      })),
    );
    // Prefer supply ids from calculated breakdown when present.
    if (supplies.length > 1) {
      const ids = supplies
        .map((r) => Number(r.Id || 0))
        .filter((n) => n > 0);
      if (ids.length) setSelectedSupplyIds(ids);
    }
    const cr = data.result.centerReport;
    setCenterReport(
      cr && typeof cr === "object" && cr.ok === true
        ? (cr as YaraneCenterReportResult)
        : null,
    );
    setSampleRows([]);
    setSampleTotal(Number(data.result.payedRows || 0));
  }

  async function loadMostamariOverlap(
    page = 1,
    pageSize = overlapPageSize,
    id = trId,
  ) {
    if (!id) return;
    const data = await post("mostamari_overlap", {
      trId: id,
      page,
      pageSize,
    });
    if (!data) return;
    const result = data.result || {};
    setOverlapOpen(true);
    setOverlapRows(Array.isArray(result.rows) ? result.rows : []);
    setOverlapMsg(result.message || null);
    setOverlapPage(Number(result.page || page));
    setOverlapPageSize(Number(result.pageSize || pageSize));
    setOverlapTotalPages(Number(result.totalPages || 1));
    setOverlapTotal(Number(result.total || 0));
    setOverlapPeopleTotal(Number(result.peopleTotal || 0));
    setOverlapCenterCount(Number(result.centerCount || 0));
    setOverlapExpanded(null);
    if (Number(result.removedRows || 0) > 0) {
      await loadReviewSummary();
    }
  }

  async function loadShebaDeviations(
    page = 1,
    target: "report" | "payList" = "report",
    opts?: { refreshSayah?: boolean },
  ) {
    if (!trId) return;
    const pageSize = 10;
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
    const msg = data.result.message || null;
    if (target === "report") {
      setCheckShowDeviations(true);
      setCheckDevRows(rows);
      setCheckDevCols(cols);
      setCheckDevMsg(msg);
      setCheckDevPage(Number(data.result.page || page));
      setCheckDevTotalPages(Number(data.result.totalPages || 1));
      setCheckDevTotal(Number(data.result.total || 0));
    } else {
      setListIbnScope("deviations");
      setListRows(rows);
      setListCols(cols);
      setListPage(Number(data.result.page || page));
      setListTotalPages(Number(data.result.totalPages || 1));
      setListTotal(Number(data.result.total || 0));
      setListLoaded(true);
    }
  }

  async function loadPersonList(page = listPage, excludeMoheb = false) {
    if (!trId) return;
    const data = await post("person_list", {
      trId,
      page,
      pageSize: 10,
      ibnScope: "all",
      excludeMoheb,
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

  // After approve (Key2) or when live calc rows exist — stream export; no Key3/FileName.
  const canDownloadDiskette =
    !!trId &&
    (payedRows > 0 || listLoaded || listTotal > 0 || approved) &&
    (approved || paySource === "live"
      ? canDownloadDisketteAccess
      : canDownloadDisketteAccess || canDownloadDraftAccess);
  /** Show «دانلود پیش‌نویس» after draft calc (ACL may still deny). */
  const showDraftDownloadBtn =
    !!trId && !approved && paySource === "draft" && payedRows > 0;
  /** ACL: تنظیمات دسترسی → دانلود پیش‌نویس */
  const canDownloadDraft = showDraftDownloadBtn && canDownloadDraftAccess;

  function denyDraftDownloadAccess() {
    setMsg(null);
    setError(
      "شما دسترسی «دانلود پیش‌نویس» ندارید — از ادمین در تنظیمات دسترسی بخواهید.",
    );
  }

  function openExportModal(opts?: { draft?: boolean }) {
    const fromDraft = !!opts?.draft;
    if (fromDraft) {
      if (!showDraftDownloadBtn) return;
      if (!canDownloadDraftAccess) {
        denyDraftDownloadAccess();
        return;
      }
    } else if (!canDownloadDiskette) {
      return;
    }
    setError(null);
    setExportFromDraft(fromDraft);
    setExportFormat("moheb-xlsx");
    setExportNationScope("all");
    setExportModalOpen(true);
  }

  function requestDiskettePartition(
    format: YaraneExportFormat,
    ibnScope: MostamariExportIbnScope,
    opts?: { draft?: boolean; nationScope?: MostamariExportNationScope },
  ) {
    const fromDraft = opts?.draft ?? exportFromDraft;
    if (fromDraft) {
      if (!trId || !showDraftDownloadBtn) return;
      if (!canDownloadDraftAccess) {
        denyDraftDownloadAccess();
        return;
      }
      if (format === "financial-doc") {
        setError("سند مالی فقط پس از تایید از جدول live");
        return;
      }
    } else if (!canDownloadDiskette || !trId) {
      return;
    }
    setPendingExport({
      format,
      ibnScope,
      draft: fromDraft,
      nationScope: opts?.nationScope ?? exportNationScope,
    });
    setExportRows(
      format === "budget-form" || format === "night-care-report"
        ? 0
        : listTotal || payedRows || 0,
    );
    setExportPartitionOpen(true);
    setError(null);
    const nation = opts?.nationScope ?? exportNationScope;
    void fetch(
      `/api/wizard/yarane/export?trId=${trId}&format=${encodeURIComponent(format)}&ibn=${encodeURIComponent(format === "budget-form" || format === "night-care-report" ? "all" : ibnScope)}&nation=${encodeURIComponent(nation)}&estimate=1`,
    )
      .then((res) => res.json().catch(() => ({})))
      .then((data) => {
        if (data?.ok) setExportRows(Number(data.rows || 0));
      })
      .catch(() => {
        /* keep hint */
      });
  }

  async function startDisketteDownload(
    format: YaraneExportFormat,
    ibnScope: MostamariExportIbnScope,
    opts?: {
      draft?: boolean;
      nationScope?: MostamariExportNationScope;
      partSize?: number;
    },
  ) {
    const fromDraft = opts?.draft ?? exportFromDraft;
    const nationScope = opts?.nationScope ?? exportNationScope;
    if (fromDraft) {
      if (!trId || !showDraftDownloadBtn) return;
      if (!canDownloadDraftAccess) {
        denyDraftDownloadAccess();
        return;
      }
      if (format === "financial-doc") {
        setError("سند مالی فقط پس از تایید از جدول live");
        return;
      }
    } else if (!canDownloadDiskette || !trId) {
      return;
    }
    const size = Math.max(0, Math.floor(opts?.partSize ?? exportPartSize) || 0);
    if (size <= 0) {
      setError("برای دانلود باید اندازه پارتیشن را وارد کنید");
      return;
    }
    const isBudget = format === "budget-form";
    const isNightCare = format === "night-care-report";
    const isAggregateReport = isBudget || isNightCare;
    const aggregateLabel = isNightCare ? "گزارش شبانه‌روزی" : "فرم بودجه";
    const scopeLabel = isAggregateReport
      ? aggregateLabel
      : MOSTAMARI_EXPORT_IBN_SCOPES.find((s) => s.id === ibnScope)?.labelFa ||
        ibnScope;
    const nationLabel = isAggregateReport
      ? "—"
      : MOSTAMARI_EXPORT_NATION_SCOPES.find((s) => s.id === nationScope)
          ?.labelFa || nationScope;
    const ext =
      YARANE_EXPORT_FORMATS.find((f) => f.id === format)?.ext || "csv";
    setExportBusy(true);
    setExportModalOpen(false);
    setExportPartitionOpen(false);
    setError(null);
    const kindLabel = isAggregateReport
      ? aggregateLabel
      : fromDraft
        ? "پیش‌نویس"
        : "دیسکت";
    setMsg(
      isAggregateReport
        ? `دانلود ${aggregateLabel} شروع شد…`
        : `دانلود ${kindLabel} (${scopeLabel} · ${nationLabel}) شروع شد…`,
    );
    const sourceQ = fromDraft ? "&source=draft" : "";
    const nationQ = isAggregateReport
      ? ""
      : `&nation=${encodeURIComponent(nationScope)}`;
    const ibnQ = isAggregateReport ? "all" : ibnScope;
    const totalRows = isAggregateReport
      ? Math.max(0, exportRows)
      : Math.max(0, exportRows || listTotal || payedRows || 0);
    const split = !totalRows || totalRows > size;
    const parts = split
      ? Math.max(1, Math.ceil(Math.max(totalRows, 1) / size))
      : 1;
    const partQ = split
      ? `&bundle=zip&partSize=${size}${totalRows > 0 ? `&parts=${parts}` : ""}`
      : `&partSize=${size}&part=1&parts=1`;
    const url = `/api/wizard/yarane/export?trId=${trId}&format=${encodeURIComponent(format)}&ibn=${encodeURIComponent(ibnQ)}${nationQ}${sourceQ}${partQ}`;
    const nationSuffix =
      !isAggregateReport && nationScope !== "all" ? `-${nationScope}` : "";
    const fallback = split
      ? `yarane-${format}-${trId}-parts.zip`
      : isBudget
        ? `yarane-budget-form-${trId}.${ext}`
        : isNightCare
          ? `yarane-night-care-${trId}.${ext}`
          : format === "kalabarg"
            ? `yarane-kalabarg-${trId}.${ext}`
          : fromDraft
            ? `yarane-draft-${trId}${nationSuffix}.${ext}`
            : `yarane-diskette-${trId}${nationSuffix}.${ext}`;
    try {
      const { downloadUrlAsFile } = await import("@/lib/browser-download");
      await downloadUrlAsFile(url, fallback);
      setMsg(`دانلود ${kindLabel} تمام شد — ${fallback}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setMsg(null);
    } finally {
      setExportBusy(false);
    }
  }

  async function approve() {
    if (!trId) return;
    if (!sayahChecked) {
      setError("قبل از تایید باید تطبیق شبا (سیاح) ذخیره شده باشد");
      setStep("sayahMatch");
      return;
    }
    const data = await post("approve", {
      trId,
      sayahGateOk: true,
    });
    if (!data) return;
    const k2 = data.result?.key2 != null ? String(data.result.key2) : null;
    if (k2) setKey2(k2);
    setApproved(true);
    setZihesabApproved(false);
    setWrittenToMain(true);
    setPaySource("live");
    const pending = Number(data.result?.mohebLivePending || 0);
    setMsg(
      pending > 0
        ? `${data.result?.message || "تایید شد"} — ${pending.toLocaleString("fa-IR")} ردیف به‌خاطر تطبیق غیریکتا در جدول اصلی ماند`
        : data.result?.message || data.message || `تراکنش #${trId} تایید شد`,
    );
    setStep("zihesab");
  }

  async function approveZihesab() {
    if (!trId) return;
    const data = await post("zihesab-approve", { trId });
    if (!data) return;
    setZihesabApproved(true);
    setMsg(data.message || "تایید ذی‌حساب ثبت شد");
    setStep("letterSend");
  }

  async function refreshPaymentRowsFromServer() {
    if (!trId) return;
    try {
      const res = await fetch(`/api/wizard/yarane?trId=${trId}`, {
        cache: "no-store",
      });
      const data = await res.json().catch(() => ({}));
      const transaction = data.transaction;
      if (!res.ok || !data.ok || !transaction) {
        throw new Error(data.message || "خواندن وضعیت ردیف‌های پرداخت ناموفق بود");
      }

      setPayedRows(Number(transaction.payedRows || 0));
      setWrittenToMain(
        !!transaction.writtenToMain || transaction.paySource === "live",
      );
      if (
        transaction.paySource === "live" ||
        transaction.paySource === "draft" ||
        transaction.paySource === "none"
      ) {
        setPaySource(transaction.paySource);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "خواندن وضعیت ردیف‌های پرداخت ناموفق بود",
      );
    }
  }

  async function cancelTxn() {
    if (!trId || !labOk || cancelBusy) return;
    const warn = approved
      ? `تراکنش #${trId} تایید شده است.\n\nلغو ایمن:\n۱) پاک شدن Key2/Key3\n۲) حذف ردیف‌های محاسبه (live + پیش‌نویس)\n۳) حذف هدر تراکنش\n\nاین کار برگشت‌پذیر نیست.`
      : `لغو و حذف پیش‌نویس #${trId}؟\n\n۱) پاک شدن محاسبه پیش‌نویس\n۲) حذف ردیف‌های محاسبه\n۳) حذف هدر تراکنش\n\nبرگشت‌پذیر نیست.`;
    if (!window.confirm(warn)) return;
    if (
      !window.confirm(`تایید نهایی: تراکنش #${trId} برای همیشه حذف شود؟`)
    ) {
      return;
    }
    setCancelBusy(true);
    setError(null);
    setMsg(null);
    try {
      const res = await fetch("/api/wizard/yarane", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "cancel",
          trId,
          deleteHeader: true,
        }),
      });
      const data = await res.json();
      if (data.db) setDb(String(data.db));
      if (typeof data.labWrites === "boolean") setLabOk(!!data.labWrites);
      if (!res.ok || !data.ok) {
        setError(data.message || "لغو ناموفق");
        return;
      }
      setMsg(data.result?.message || `تراکنش #${trId} لغو شد`);
      clearWizardState();
      router.replace("/request/new");
    } catch {
      setError("خطای شبکه");
    } finally {
      setCancelBusy(false);
    }
  }

  function goToStep(next: WizardStepId) {
    setError(null);
    const normalized = normalizeWizardStep(next);
    const alreadyCalculated =
      paySource === "draft" || paySource === "live" || payedRows > 0;
    if (
      normalized === "sayahMatch" &&
      !preprocessSaved &&
      !approved &&
      !alreadyCalculated
    ) {
      setError("ابتدا پیش‌پردازش شبا و شناسه را ذخیره کنید");
      setStep("shebaPreprocess");
      return;
    }
    if (
      normalized !== "sayahMatch" &&
      normalized !== "shebaPreprocess" &&
      stepIndex(normalized) > stepIndex("sayahMatch") &&
      !sayahChecked &&
      !approved &&
      !alreadyCalculated
    ) {
      setError("ابتدا تطبیق شبا را ذخیره کنید");
      setStep("sayahMatch");
      return;
    }
    setStep(normalized);
    if (
      (normalized === "zihesab" || normalized === "letterSend" || normalized === "readyPay") &&
      !approved
    ) {
      setError("ابتدا پس از تعیین خطاهای محب، ردیف‌ها را در جدول اصلی بنویسید");
      setStep(payedRows > 0 ? "moheb" : "report");
      return;
    }
    if ((normalized === "letterSend" || normalized === "readyPay") && !zihesabApproved) {
      setError("ابتدا تایید ذی‌حساب را انجام دهید");
      setStep("zihesab");
      return;
    }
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
          const alreadyCalculated =
            paySource === "draft" ||
            paySource === "live" ||
            payedRows > 0;
          const progressDone = (() => {
            switch (s.id) {
              case "family":
              case "type":
                return !!trId;
              case "shebaPreprocess":
              case "sayahMatch":
                return alreadyCalculated || approved;
              case "calculate":
                return alreadyCalculated || approved;
              case "report":
              case "moheb":
                return alreadyCalculated || approved || i < idx;
              case "zihesab":
                return approved && zihesabApproved;
              case "letterSend":
              case "readyPay":
                return zihesabApproved;
              default:
                return false;
            }
          })();
          const done = progressDone || i < idx;
          const active = i === idx;
          const state = [
            active ? "is-active" : "",
            done ? "is-done" : "",
          ]
            .filter(Boolean)
            .join(" ");
          return (
            <button
              key={s.id}
              type="button"
              className={`stepper-item ${state}`}
              onClick={() => goToStep(s.id)}
              title={s.optional ? `${s.label} (اختیاری)` : s.label}
            >
              <div className="stepper-dot">{done ? "✓" : i + 1}</div>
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
      {msg ? <div className="text-xs text-[var(--brand)]">{msg}</div> : null}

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
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="btn btn-ghost btn-step-continue"
                  onClick={() => goToStep("type")}
                >
                  ادامه
                </button>
              </div>
            </>
          ) : (
            <>
              {(() => {
                const canYarane =
                  allowedSupplyIds === null || allowedSupplyIds.length > 0;
                const canMostamari =
                  allowedMostamariIds === null ||
                  allowedMostamariIds.length > 0;
                return (
                  <>
                    {!canYarane && !canMostamari ? (
                      <p className="text-sm text-[var(--bad)]">
                        هیچ نوع دیسکت برای حساب شما مجاز نیست — از ادمین در تنظیمات
                        دسترسی بخواهید.
                      </p>
                    ) : null}
                    <div className="grid sm:grid-cols-2 gap-3">
                      {canYarane ? (
                        <button
                          type="button"
                          className={`type-card text-right ${family === "yarane" ? "is-selected" : ""}`}
                          onClick={() => setFamily("yarane")}
                        >
                          <div className="font-semibold">یارانه مراکز</div>
                        </button>
                      ) : null}
                      {canMostamari ? (
                        <button
                          type="button"
                          className={`type-card text-right ${family === "mostamari" ? "is-selected" : ""}`}
                          onClick={() => setFamily("mostamari")}
                        >
                          <div className="font-semibold">مستمری</div>
                        </button>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="btn btn-ghost btn-step-continue"
                      disabled={
                        !family ||
                        (family === "yarane" && !canYarane) ||
                        (family === "mostamari" && !canMostamari)
                      }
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
                    </div>
                  </>
                );
              })()}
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
            {priorStepsLocked && (supplyLocationId !== "" || selectedTypes.length > 0) ? (
              <>
                {selectedTypes.length > 1 ? (
                  <ul className="mt-2 space-y-2">
                    {selectedTypes.map((t) => (
                      <li key={t.supplyLocationId} className="text-sm">
                        <div className="font-semibold">
                          #{t.supplyLocationId} · {t.shortFa}
                        </div>
                        <div className="text-xs font-normal text-[var(--ink-soft)] mt-0.5 leading-5">
                          {t.titleFa}
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <SupplyLockedLabel
                    selectedType={selectedType}
                    supplyLocationId={supplyLocationId}
                  />
                )}
                <p className="text-[11px] text-[var(--ink-soft)] mt-2">
                  انتخاب‌های مراحل قبل قفل است و قابل تغییر نیست.
                </p>
              </>
            ) : trId ? (
              <>
                <SupplySelect
                  id="yrn-type"
                  value={supplyLocationId}
                  onChange={(v) => {
                    setSupplyLocationId(v);
                    setSelectedSupplyIds(v === "" ? [] : [Number(v)]);
                  }}
                  docTypes={docTypes}
                  extraTypes={extraTypes}
                />
                {supplyLocationId === "" ? (
                  <p className="text-[11px] text-[var(--bad)] mt-2 leading-5">
                    محل تأمین این تراکنش از دیتابیس مشخص نشد — قبل از محاسبه یک نوع
                    انتخاب کنید.
                  </p>
                ) : null}
              </>
            ) : (
              <SupplySelect
                id="yrn-type"
                multiple
                value={selectedSupplyIds}
                onChange={(ids) => {
                  setSelectedSupplyIds(ids);
                  setSupplyLocationId(ids[0] ?? "");
                }}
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
          {!trId && scheduleBlock ? (
            <p className="text-sm text-[var(--bad)] leading-7">
              ایجاد تراکنش جدید تا تاریخ شروع بعدی مجاز نیست: {scheduleBlock}
            </p>
          ) : null}
          {!priorStepsLocked && !trId && selectedTypes.length > 0 ? (
            <div className="rounded-xl border border-[var(--line)] bg-[var(--paper-2)] px-3 py-3 space-y-2">
              <div className="text-sm font-semibold">
                توضیحات محل‌های تأمین انتخاب‌شده
              </div>
              <ul className="space-y-2">
                {selectedTypes.map((t) => (
                  <li key={t.supplyLocationId} className="text-sm leading-7">
                    <span className="font-medium">
                      #{t.supplyLocationId} · {t.shortFa}
                    </span>
                    <span className="text-[var(--ink-soft)]">
                      {" — "}
                      {t.titleFa}
                      {!t.fromDoc ? " · خارج از فهرست اصلی سند" : ""}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2 items-center">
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
              className={`${trId ? "btn btn-ghost" : "btn btn-primary"}`}
              disabled={
                (trId
                  ? supplyLocationId === ""
                  : selectedSupplyIds.length === 0) ||
                busy ||
                (!trId && (!labOk || !canCreate || !date || !!scheduleBlock))
              }
              onClick={() => {
                if (trId) {
                  setPriorStepsLocked(true);
                  goToStep("shebaPreprocess");
                  return;
                }
                if (!selectedTypes.length) return;
                if (selectedTypes.length === 1) {
                  setTitle(
                    defaultYaraneTxnTitle(selectedTypes[0]!.shortFa, date),
                  );
                } else {
                  setTitle(
                    defaultYaraneTxnTitle(
                      `چند محل تأمین (${selectedTypes.length})`,
                      date,
                    ),
                  );
                }
                setCreateConfirmOpen(true);
              }}
            >
              {busy && !trId ? <LoadingSpinner size="sm" inline /> : null}
              {trId ? "ادامه" : "ادامه"}
            </button>
            {canShowCancel ? (
              <button
                type="button"
                className="btn btn-danger btn-step-end"
                disabled={busy || cancelBusy}
                title="لغو ایمن — حذف محاسبه و هدر"
                onClick={() => void cancelTxn()}
              >
                {cancelBusy ? <LoadingSpinner size="sm" inline /> : null}
                لغو و حذف تراکنش
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {step === "shebaPreprocess" && trId ? (
        <YaraneShebaReviewPanel
          mode="preprocess"
          family="yarane"
          trId={trId}
          isAdmin={isAdmin}
          busy={busy}
          onBusy={setSayahBusy}
          onError={setError}
          gateOk={sayahGateOk}
          onGateChange={setSayahGateOk}
          onCheckedChange={setSayahChecked}
          onPreprocessSaved={setPreprocessSaved}
          onPrev={() => setStep("type")}
          onNext={() => {
            if (!preprocessSaved) {
              setError("ابتدا پیش‌پردازش را ذخیره کنید");
              return;
            }
            goToStep("sayahMatch");
          }}
          hint={
            <>
              قبل از سیاح، شناسه و شبای مراکز این تراکنش پیش‌پردازش می‌شود و فقط
              ایراد ورود داده در جدول ShebaPreprocess ذخیره می‌شود.
            </>
          }
          beside={
            canShowCancel ? (
              <button
                type="button"
                className="btn btn-danger btn-step-end"
                disabled={busy || sayahBusy || cancelBusy}
                title="لغو ایمن — حذف محاسبه و هدر"
                onClick={() => void cancelTxn()}
              >
                {cancelBusy ? <LoadingSpinner size="sm" inline /> : null}
                لغو و حذف تراکنش
              </button>
            ) : null
          }
        />
      ) : null}

      {step === "sayahMatch" && trId ? (
        <YaraneShebaReviewPanel
          mode="sayah"
          family="yarane"
          trId={trId}
          isAdmin={isAdmin}
          busy={busy}
          onBusy={setSayahBusy}
          onError={setError}
          gateOk={sayahGateOk}
          preprocessSaved={preprocessSaved || payedRows > 0}
          onGateChange={setSayahGateOk}
          onCheckedChange={setSayahChecked}
          onPrev={() => setStep("shebaPreprocess")}
          onNext={() => {
            if (!sayahChecked) {
              setError("ابتدا تطبیق شبا را ذخیره کنید");
              return;
            }
            goToStep("calculate");
          }}
          nextDisabled={!sayahChecked}
          hint={
            <>
              همه مراکز با شبای دانلود و شناسه مرکز در سیاح تطبیق داده می‌شوند.
              اگر شبا تطبیق ندهد، شبای دیگر همان مرکز هم آزموده می‌شود.
            </>
          }
          beside={
            canShowCancel ? (
              <button
                type="button"
                className="btn btn-danger btn-step-end"
                disabled={busy || sayahBusy || cancelBusy}
                title="لغو ایمن — حذف محاسبه و هدر"
                onClick={() => void cancelTxn()}
              >
                {cancelBusy ? <LoadingSpinner size="sm" inline /> : null}
                لغو و حذف تراکنش
              </button>
            ) : null
          }
        />
      ) : null}

      {step === "calculate" ? (
        <div className="panel p-5 space-y-4">
          <h2 className="font-[family-name:var(--font-display)] text-2xl">محاسبه پیش‌نویس</h2>
          {calcDraft ? (
            <p className="text-sm text-[var(--ink-soft)] leading-7 rounded-xl border border-[var(--line)] bg-[var(--paper)] px-3 py-2">
              حالت پیش‌نویس فعال است
              {paySource === "draft"
                ? " — ردیف‌ها در Draft تا تایید نگه داشته می‌شوند."
                : paySource === "live"
                  ? " — این تراکنش از قبل ردیف live دارد؛ محاسبه مجدد بدون نوشتن (dry-run) است."
                  : " — محاسبه در جدول پیش‌نویس نوشته می‌شود و با تایید ارتقا می‌یابد."}
            </p>
          ) : null}
          <div className="grid sm:grid-cols-3 gap-3 text-sm">
            <div className="rounded-xl border border-[var(--line)] p-3">
              <div className="text-xs text-[var(--ink-soft)]">شناسه تراکنش</div>
              <div className="font-semibold mt-1">#{trId || "—"}</div>
            </div>
            <div className="rounded-xl border border-[var(--line)] p-3">
              <div className="text-xs text-[var(--ink-soft)]">عنوان</div>
              <div className="font-semibold mt-1">{title || "—"}</div>
            </div>
            <div className="rounded-xl border border-[var(--line)] p-3">
              <div className="text-xs text-[var(--ink-soft)]">کد محل تأمین اعتبار</div>
              <div className="font-semibold mt-1">
                {selectedType
                  ? `#${selectedType.supplyLocationId} · ${selectedType.shortFa}`
                  : supplyLocationId !== ""
                    ? `#${supplyLocationId}`
                    : "—"}
              </div>
            </div>
          </div>
          {approved ? (
            <div className="rounded-xl bg-[#fff8e6] text-[#8a6d1d] px-4 py-3 text-sm">
              این تراکنش تایید شده است — محاسبه مجدد ممکن نیست. می‌توانید بین مراحل جابه‌جا
              شوید.
            </div>
          ) : null}
          {calcSupplyIds.length === 0 && !approved ? (
            <div className="field max-w-xl space-y-2">
              <label htmlFor="yrn-calc-type">انتخاب محل تأمین برای محاسبه</label>
              <SupplySelect
                id="yrn-calc-type"
                multiple
                value={selectedSupplyIds}
                onChange={(ids) => {
                  setSelectedSupplyIds(ids);
                  setSupplyLocationId(ids[0] ?? "");
                  if (ids.length) setPriorStepsLocked(true);
                }}
                docTypes={docTypes}
                extraTypes={extraTypes}
              />
              <p className="text-xs text-[var(--bad)] leading-5">
                بدون محل تأمین دکمه محاسبه غیرفعال است — نوع را اینجا انتخاب کنید.
              </p>
            </div>
          ) : selectedTypes.length > 0 ? (
            <div className="rounded-xl border border-[var(--line)] bg-[var(--paper-2)] px-3 py-3 space-y-1.5 text-sm">
              <div className="font-semibold text-xs text-[var(--ink-soft)]">
                محل‌های تأمین این محاسبه
              </div>
              {selectedTypes.map((t) => (
                <div key={t.supplyLocationId} className="leading-6">
                  <span className="font-medium">
                    #{t.supplyLocationId} · {t.shortFa}
                  </span>
                  <span className="text-[var(--ink-soft)]">
                    {" — "}
                    {t.titleFa}
                  </span>
                </div>
              ))}
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2 items-center">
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
                approved ||
                !labOk ||
                !trId ||
                calcSupplyIds.length === 0 ||
                !sayahChecked
              }
              title={
                approved
                  ? "پس از تایید محاسبه مجدد ممکن نیست"
                  : calcSupplyIds.length === 0
                    ? "ابتدا محل تأمین اعتبار را انتخاب کنید"
                    : !sayahChecked
                      ? "ابتدا تطبیق شبا را ذخیره کنید"
                      : !labOk
                        ? "هدف فعلی فقط خواندنی است — lab یا تولید (155) با دسترسی نوشتن را انتخاب کنید"
                        : calcSupplyIds.length > 1
                          ? `محاسبه ${calcSupplyIds.length} محل تأمین`
                          : "اجرای CalculateMarakezYarane روی دیتابیس فعال"
              }
              onClick={runCalculate}
            >
              {busy ? <LoadingSpinner size="sm" inline /> : null}
              {approved
                ? "محاسبه قفل است"
                : payedRows > 0
                  ? "اجرای مجدد"
                  : calcSupplyIds.length > 1
                    ? `اجرای محاسبه (${calcSupplyIds.length.toLocaleString("fa-IR")} محل)`
                    : "اجرای محاسبه"}
            </button>
            {busy && !approved ? (
              <button type="button" className="btn btn-ghost" onClick={() => void stopCalculate()}>
                توقف
              </button>
            ) : null}
            {showDraftDownloadBtn ? (
              <button
                type="button"
                className={`btn btn-ghost${!canDownloadDraftAccess ? " opacity-50" : ""}`}
                disabled={exportBusy}
                aria-disabled={!canDownloadDraftAccess}
                title={
                  canDownloadDraftAccess
                    ? "دانلود دیسکت از جدول پیش‌نویس"
                    : "دسترسی «دانلود پیش‌نویس» ندارید"
                }
                onClick={() => openExportModal({ draft: true })}
              >
                {exportBusy ? <LoadingSpinner size="sm" inline /> : null}
                دانلود پیش‌نویس
              </button>
            ) : approved || paySource === "live" ? (
              <button
                type="button"
                className="btn btn-ghost"
                disabled={!canDownloadDiskette || exportBusy}
                onClick={() => openExportModal()}
              >
                {exportBusy ? <LoadingSpinner size="sm" inline /> : null}
                دانلود
              </button>
            ) : null}
            {payedRows > 0 ? (
              <button
                type="button"
                className="btn btn-ghost"
                disabled={busy}
                onClick={() => goToStep("report")}
              >
                ادامه
              </button>
            ) : null}
            {canShowCancel ? (
              <button
                type="button"
                className="btn btn-danger btn-step-end"
                disabled={busy || cancelBusy}
                title="لغو ایمن — حذف محاسبه و هدر"
                onClick={() => void cancelTxn()}
              >
                {cancelBusy ? <LoadingSpinner size="sm" inline /> : null}
                لغو و حذف تراکنش
              </button>
            ) : null}
            {!labOk ? (
              <span className="text-xs text-[var(--ink-soft)] self-center">
                هدف فعلی خواندنی است — برای اجرا، lab یا تولید (155) با نوشتن را انتخاب کنید
              </span>
            ) : null}
          </div>
        </div>
      ) : null}

      {step === "report" ? (
        <div className="panel p-5 space-y-4">
          <h2 className="font-[family-name:var(--font-display)] text-2xl">گزارش پیش‌نویس</h2>
          <p className="text-sm text-[var(--ink-soft)] leading-7">
            خلاصهٔ محاسبه یارانه (تعداد، مبلغ، محل تأمین). مغایرت شبا و شناسه در
            پیش‌پردازش و تطبیق سیاح بررسی و ذخیره شده است.
          </p>
          <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="rounded-xl border border-[var(--line)] p-3">
              <div className="text-xs text-[var(--ink-soft)]">تعداد ردیف محاسبه</div>
              <div className="font-semibold mt-1 text-lg">
                {payedRows.toLocaleString("fa-IR")}
              </div>
            </div>
            <div className="rounded-xl border border-[var(--line)] p-3">
              <div className="text-xs text-[var(--ink-soft)]">محل تأمین</div>
              <div className="font-semibold mt-1 text-sm leading-6">
                {selectedTypes.length > 1
                  ? `${selectedTypes.length.toLocaleString("fa-IR")} محل تأمین`
                  : selectedType
                    ? selectedType.titleFa
                    : supplyLocationId !== ""
                      ? `#${supplyLocationId}`
                      : "—"}
              </div>
            </div>
            <div className="rounded-xl border border-[var(--line)] p-3">
              <div className="text-xs text-[var(--ink-soft)]">جمع یارانه (کشوری / دیسکت)</div>
              <div className="font-semibold mt-1 text-lg">
                {subsidySum.toLocaleString("fa-IR")}
              </div>
            </div>
            <div className="rounded-xl border border-[var(--line)] p-3">
              <div className="text-xs text-[var(--ink-soft)]">تعداد مراکز</div>
              <div className="font-semibold mt-1 text-lg">
                {centerCount.toLocaleString("fa-IR")}
              </div>
            </div>
            <div className="rounded-xl border border-[var(--line)] p-3">
              <div className="text-xs text-[var(--ink-soft)]">فوت‌شدگان (حذف از محاسبه)</div>
              <div className="font-semibold mt-1 text-lg">
                {deadCount.toLocaleString("fa-IR")}
              </div>
              <div className="text-xs text-[var(--ink-soft)] mt-1">
                جمع مبلغ: {deadSubsidySum.toLocaleString("fa-IR")}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 items-center">
            <button type="button" className="btn btn-ghost" onClick={() => setStep("calculate")}>
              قبلی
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
            {showDraftDownloadBtn ? (
              <button
                type="button"
                className={`btn btn-primary${!canDownloadDraftAccess ? " opacity-50" : ""}`}
                disabled={exportBusy}
                aria-disabled={!canDownloadDraftAccess}
                title={
                  canDownloadDraftAccess
                    ? "دانلود دیسکت از جدول پیش‌نویس"
                    : "دسترسی «دانلود پیش‌نویس» ندارید"
                }
                onClick={() => openExportModal({ draft: true })}
              >
                {exportBusy ? <LoadingSpinner size="sm" inline /> : null}
                دانلود پیش‌نویس
              </button>
            ) : canDownloadDiskette ? (
              <button
                type="button"
                className="btn btn-primary"
                disabled={exportBusy}
                onClick={() => openExportModal()}
              >
                {exportBusy ? <LoadingSpinner size="sm" inline /> : null}
                دانلود
              </button>
            ) : null}
            {selectedSupplyIds.includes(2) ||
            Number(supplyLocationId) === 2 ||
            supplyBreakdown.some((r) => r.Id === 2) ? (
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy || payedRows <= 0}
                title="افراد محل تأمین ۲ که مستمری ۳۷، ۴۰ یا ۴۳ دارند به جدول چند محل تأمین منتقل می‌شوند و از پیش‌نویس حذف می‌شوند"
                onClick={() => void loadMostamariOverlap(1, overlapPageSize)}
              >
                {busy && overlapOpen ? (
                  <LoadingSpinner size="sm" inline />
                ) : null}
                حذف افراد ۳۷، ۴۰ و ۴۳ از پیش‌نویس
              </button>
            ) : null}
            {trId &&
            (selectedSupplyIds.includes(2) ||
              Number(supplyLocationId) === 2 ||
              supplyBreakdown.some((r) => r.Id === 2)) ? (
              <Link
                href={`/reports/excluded-multi-supply?trId=${trId}`}
                className="btn btn-ghost"
              >
                گزارش حذف‌شدگان محل تأمین ۲
              </Link>
            ) : null}
            <button
              type="button"
              className="btn btn-ghost"
              disabled={busy || (payedRows <= 0 && !key2)}
              onClick={() => goToStep("moheb")}
            >
              ادامه
            </button>
            {canShowCancel ? (
              <button
                type="button"
                className="btn btn-danger btn-step-end"
                disabled={busy || cancelBusy}
                title="لغو ایمن — حذف محاسبه و هدر"
                onClick={() => void cancelTxn()}
              >
                {cancelBusy ? <LoadingSpinner size="sm" inline /> : null}
                لغو و حذف تراکنش
              </button>
            ) : null}
          </div>
          {overlapOpen ? (
            <div className="space-y-2">
              {overlapMsg ? (
                <div className="rounded-xl bg-[#fff8e6] text-[#8a6d1d] px-4 py-3 text-sm">
                  {overlapMsg}
                </div>
              ) : null}
              <div className="requests-table w-full border border-[var(--line)] rounded-xl overflow-x-auto">
                <table className="data">
                  <thead>
                    <tr>
                      <th className="w-12"> </th>
                      <th>مرکز</th>
                      <th>شهر</th>
                      <th>تلفن</th>
                      <th>تعداد افراد</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overlapRows.length === 0 ? (
                      <tr>
                        <td colSpan={5}>فرد مشترکی یافت نشد</td>
                      </tr>
                    ) : (
                      overlapRows.map((row) => {
                        const centerId = Number(row.centerId || 0);
                        const open = overlapExpanded === centerId;
                        const people = Array.isArray(row.people)
                          ? (row.people as Array<Record<string, unknown>>)
                          : [];
                        return (
                          <Fragment key={centerId}>
                            <tr>
                              <td>
                                <button
                                  type="button"
                                  className="btn btn-ghost text-xs !px-2 !py-1"
                                  aria-expanded={open}
                                  aria-label={open ? "بستن جزئیات مرکز" : "نمایش افراد مرکز"}
                                  disabled={busy}
                                  onClick={() =>
                                    setOverlapExpanded(open ? null : centerId)
                                  }
                                >
                                  {open ? "▾" : "◂"}
                                </button>
                              </td>
                              <td>{String(row.center || "بدون مرکز")}</td>
                              <td>{String(row.city || "—")}</td>
                              <td dir="ltr">{String(row.tel || "—")}</td>
                              <td>{Number(row.personCount || 0).toLocaleString("fa-IR")}</td>
                            </tr>
                            {open ? (
                              <tr>
                                <td colSpan={5} className="bg-[#f7fafb] p-2">
                                  <table className="data">
                                    <thead>
                                      <tr>
                                        <th>نام</th>
                                        <th>نام خانوادگی</th>
                                        <th>کد ملی</th>
                                        <th>محل تأمین مستمری</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {people.map((person) => (
                                        <tr key={Number(person.personId)}>
                                          <td>{String(person.firstName || "—")}</td>
                                          <td>{String(person.lastName || "—")}</td>
                                          <td>{String(person.nid || "—")}</td>
                                          <td>{String(person.mostamariSupplies || "—")}</td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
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
              <TablePager
                page={overlapPage}
                totalPages={overlapTotalPages}
                total={overlapTotal}
                loading={busy}
                pageSize={overlapPageSize}
                onPageChange={(p) => {
                  void loadMostamariOverlap(p, overlapPageSize);
                }}
                onPageSizeChange={(size) => {
                  void loadMostamariOverlap(1, size);
                }}
              />
              <div className="text-xs text-[var(--ink-soft)]">
                {overlapPeopleTotal.toLocaleString("fa-IR")} نفر در{" "}
                {overlapCenterCount.toLocaleString("fa-IR")} مرکز
              </div>
            </div>
          ) : null}
          {supplyBreakdown.length > 1 ? (
            <div className="requests-table w-full border border-[var(--line)] rounded-xl overflow-x-auto">
              <table className="data">
                <thead>
                  <tr>
                    <th>ردیف</th>
                    <th>کد محل تأمین</th>
                    <th>عنوان</th>
                    <th>تعداد</th>
                    <th>جمع یارانه</th>
                  </tr>
                </thead>
                <tbody>
                  {supplyBreakdown.map((r, i) => (
                    <tr key={`${r.Id}-${i}`}>
                      <td>{(i + 1).toLocaleString("fa-IR")}</td>
                      <td dir="ltr">#{r.Id}</td>
                      <td>{r.Title || "—"}</td>
                      <td dir="ltr">{r.cnt.toLocaleString("fa-IR")}</td>
                      <td dir="ltr">
                        {r.subsidySum.toLocaleString("fa-IR")}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="font-semibold border-t border-[var(--line)]">
                    <td>جمع</td>
                    <td />
                    <td>
                      {supplyBreakdown.length.toLocaleString("fa-IR")} محل تأمین
                    </td>
                    <td dir="ltr">
                      {supplyBreakdown
                        .reduce((s, r) => s + r.cnt, 0)
                        .toLocaleString("fa-IR")}
                    </td>
                    <td dir="ltr">
                      {supplyBreakdown
                        .reduce((s, r) => s + r.subsidySum, 0)
                        .toLocaleString("fa-IR")}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          ) : null}
          {centerReport ? (
            <YaraneCenterReportTable report={centerReport} />
          ) : null}
          {checkDevMsg && checkShowDeviations ? (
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
                Tel: "تلفن تماس",
                CenterActive: "وضعیت مرکز",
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
              جدول کامل محاسبه اینجا نشان داده نمی‌شود. مغایرت شبا در مراحل پیش‌پردازش
              و سیاح آمده است.
            </p>
          )}
        </div>
      ) : null}

      {step === "payList" ? (
        <div className="panel p-5 space-y-4">
          <h2 className="font-[family-name:var(--font-display)] text-2xl">لیست پرداخت</h2>
          <p className="text-sm text-[var(--ink-soft)] leading-7">
            لیست افراد محاسبه‌شده را بروزرسانی کنید.
            {paySource === "draft"
              ? " در حالت پیش‌نویس با دسترسی ACL «دانلود پیش‌نویس» می‌توانید فایل بگیرید؛ دیسکت نهایی پس از تایید."
              : " دانلود کامل دیسکت در مرحله بعد از تایید انجام می‌شود."}
          </p>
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
              پیش‌نمایش
            </button>
            <button
              type="button"
              className={`btn ${listActionActive === "deviations" ? "btn-primary" : "btn-ghost"}`}
              disabled={busy || !trId || (payedRows <= 0 && !key2)}
              title="فاقد شبا + عدم تطبیق سیاح با شرح مغایرت"
              onClick={() => {
                setListActionActive("deviations");
                setListPage(1);
                // Reuse Sayah cache from step 4 when present (fast).
                void loadShebaDeviations(1, "payList", { refreshSayah: false });
              }}
            >
              مغایرت شبا
            </button>
            {showDraftDownloadBtn ? (
              <button
                type="button"
                className={`btn ${listActionActive === "download" ? "btn-primary" : "btn-ghost"}${!canDownloadDraftAccess ? " opacity-50" : ""}`}
                disabled={exportBusy}
                aria-disabled={!canDownloadDraftAccess}
                title={
                  canDownloadDraftAccess
                    ? "دانلود دیسکت از جدول پیش‌نویس"
                    : "دسترسی «دانلود پیش‌نویس» ندارید"
                }
                onClick={() => {
                  setListActionActive("download");
                  openExportModal({ draft: true });
                }}
              >
                {exportBusy ? <LoadingSpinner size="sm" inline /> : null}
                دانلود پیش‌نویس
              </button>
            ) : (
              <button
                type="button"
                className={`btn ${listActionActive === "download" ? "btn-primary" : "btn-ghost"}`}
                disabled={!canDownloadDiskette || exportBusy}
                title={
                  !canDownloadDisketteAccess
                    ? "دانلود دیسکت در دسترسی شما فعال نیست"
                    : canDownloadDiskette
                      ? "انتخاب قالب فایل"
                      : "پس از محاسبه و وجود ردیف پرداخت فعال می‌شود"
                }
                onClick={() => {
                  setListActionActive("download");
                  openExportModal();
                }}
              >
                {exportBusy ? <LoadingSpinner size="sm" inline /> : null}
                دانلود
              </button>
            )}
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                setListActionActive(null);
                goToStep("diskette");
              }}
            >
              ادامه
            </button>
            {canShowCancel ? (
              <button
                type="button"
                className="btn btn-danger btn-step-end"
                disabled={busy || cancelBusy}
                title="لغو ایمن — حذف محاسبه و هدر"
                onClick={() => void cancelTxn()}
              >
                {cancelBusy ? <LoadingSpinner size="sm" inline /> : null}
                لغو و حذف تراکنش
              </button>
            ) : null}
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
                Tel: "تلفن تماس",
                CenterActive: "وضعیت مرکز",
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
              هنوز لیستی بارگذاری نشده — «پیش‌نمایش» یا «مغایرت شبا» را بزنید.
            </p>
          )}
        </div>
      ) : null}

      {createConfirmOpen ? (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="yarane-create-confirm-title"
          onClick={() => !busy && setCreateConfirmOpen(false)}
        >
          <div
            className="panel w-full max-w-lg p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3
              id="yarane-create-confirm-title"
              className="font-[family-name:var(--font-display)] text-xl"
            >
              تایید ایجاد تراکنش
            </h3>
            <p className="text-sm leading-7">
              آیا از ایجاد تراکنش برای{" "}
              {selectedTypes.length.toLocaleString("fa-IR")} محل تأمین
              انتخاب‌شده مطمئن هستید؟
            </p>
            <ul className="max-h-56 overflow-auto space-y-2 rounded-xl border border-[var(--line)] bg-[var(--paper-2)] px-3 py-3 text-sm">
              {selectedTypes.map((t) => (
                <li key={t.supplyLocationId} className="leading-6">
                  <div className="font-medium">
                    #{t.supplyLocationId} · {t.shortFa}
                  </div>
                  <div className="text-xs text-[var(--ink-soft)] mt-0.5">
                    {t.titleFa}
                  </div>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2 justify-end">
              <button
                type="button"
                className="btn btn-ghost"
                disabled={busy}
                onClick={() => setCreateConfirmOpen(false)}
              >
                انصراف
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy || !selectedTypes.length}
                onClick={() => {
                  setPriorStepsLocked(true);
                  void createTxn(selectedSupplyIds);
                }}
              >
                {busy ? <LoadingSpinner size="sm" inline /> : null}
                بله، ایجاد کن
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {exportModalOpen ? (
        <div
          className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="yarane-export-title"
          onClick={() => !exportBusy && setExportModalOpen(false)}
        >
          <div
            className="panel w-full max-w-lg max-h-[85vh] overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 shrink-0 px-5 pt-5 pb-3">
              <div>
                <h3
                  id="yarane-export-title"
                  className="font-[family-name:var(--font-display)] text-xl"
                >
                  {exportFromDraft
                    ? "دانلود پیش‌نویس یارانه"
                    : "دانلود یارانه"}
                </h3>
                <p className="text-xs text-[var(--ink-soft)] mt-1">
                  تراکنش #{trId}
                  {exportFromDraft ? " · از جدول پیش‌نویس" : ""}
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

            <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5 space-y-4">
            <div className="rounded-xl border border-[var(--line)] bg-[var(--paper)] p-3 text-xs space-y-1.5">
              <p className="leading-6">
                {exportFromDraft
                  ? "در حالت پیش‌نویس، قالب محب برای ارسال به سامانه محب انتخاب شده است."
                  : exportAdvice.reasonFa}
              </p>
              <p className="text-[var(--ink-soft)]">
                پیشنهاد:{" "}
                <strong>
                  {exportFromDraft
                    ? "فرمت محب"
                    : YARANE_EXPORT_FORMATS.find(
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
                onClick={() =>
                  setExportFormat(exportFromDraft ? "moheb-xlsx" : exportAdvice.format)
                }
              >
                اعمال پیشنهاد قالب
              </button>
            </div>

            <label className="block space-y-1 text-sm">
              <span className="font-semibold">قالب فایل</span>
              <select
                className="w-full rounded-lg border border-[var(--line)] bg-transparent px-3 py-2 text-sm"
                value={exportFormat}
                onChange={(e) => setExportFormat(e.target.value as YaraneExportFormat)}
              >
                {YARANE_EXPORT_FORMATS.filter(
                  (f) =>
                    !(exportFromDraft && f.id === "financial-doc") &&
                    (f.id !== "night-care-report" ||
                      calcSupplyIds.includes(2)),
                ).map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.labelFa}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="btn btn-primary w-full justify-center"
              disabled={
                exportBusy ||
                (exportFromDraft ? !canDownloadDraftAccess : !canDownloadDiskette)
              }
              onClick={() =>
                requestDiskettePartition(exportFormat, "all", {
                  draft: exportFromDraft,
                  nationScope: "all",
                })
              }
            >
              {exportBusy ? <LoadingSpinner size="sm" inline /> : null}
              {exportFromDraft ? "دانلود پیش‌نویس" : "دانلود"}
            </button>
            </div>
          </div>
        </div>
      ) : null}

      <DiskettePartitionDialog
        open={exportPartitionOpen && !!pendingExport}
        titleId="yarane-wizard-partition-title"
        subtitle={
          pendingExport?.format === "budget-form" ||
          pendingExport?.format === "night-care-report"
            ? YARANE_EXPORT_FORMATS.find(
                (format) => format.id === pendingExport?.format,
              )?.labelFa
            : MOSTAMARI_EXPORT_IBN_SCOPES.find(
                (s) => s.id === pendingExport?.ibnScope,
              )?.labelFa
        }
        rows={
          pendingExport?.format === "night-care-report"
            ? exportRows
            : exportRows || listTotal || payedRows
        }
        partSize={exportPartSize}
        busy={exportBusy}
        error={error}
        onPartSize={setExportPartSize}
        onBack={() => {
          setExportPartitionOpen(false);
          setPendingExport(null);
        }}
        onConfirm={() => {
          if (!pendingExport) return;
          void startDisketteDownload(pendingExport.format, pendingExport.ibnScope, {
            draft: pendingExport.draft,
            nationScope: pendingExport.nationScope,
            partSize: exportPartSize,
          });
        }}
      />

      {step === "finalApprove" ? (
        <div className="panel p-5 space-y-4">
          <h2 className="font-[family-name:var(--font-display)] text-2xl">
            {approved ? "تایید شد" : "تایید و ارتقا"}
          </h2>
          {!approved ? (
            <p className="text-sm text-[var(--ink-soft)] leading-7">
              ردیف‌های پیش‌نویس که از مرحله محب گذشته‌اند به جدول اصلی نوشته می‌شوند.
              برگشتی‌های محب با شناسه همین تراکنش در جدول برگشتی می‌مانند.
            </p>
          ) : null}
          <div className="rounded-xl border border-[var(--line)] px-4 py-3 space-y-1">
            <p className="text-sm font-semibold">عدم تطابق محب</p>
            <p className="text-xs text-[var(--ink-soft)]">
              تعداد ردیف‌های برگشتی ذخیره‌شده که از پیش‌نویس زیر کنار گذاشته شده‌اند.
            </p>
            <p className="text-2xl font-semibold">
              {mohebMismatchCount == null
                ? "…"
                : mohebMismatchCount.toLocaleString("fa-IR")}
            </p>
          </div>
          <div className="space-y-2">
            <h3 className="font-[family-name:var(--font-display)] text-xl">لیست پرداخت</h3>
            <p className="text-sm text-[var(--ink-soft)] leading-7">
              پیش‌نویس این تراکنش بدون ردیف‌های عدم تطابق محب.
            </p>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={busy || !trId}
              onClick={() => void loadPersonList(1, true)}
            >
              پیش‌نمایش
            </button>
            {listLoaded ? (
              <FaDataTable
                columns={listCols}
                columnTitles={{
                  FirstName: "نام",
                  LastName: "نام خانوادگی",
                  NID: "کد ملی",
                  Center: "مرکز",
                  Tel: "تلفن تماس",
                  CenterActive: "وضعیت مرکز",
                  Account: "حساب",
                  NationalId: "شناسه مرکز",
                  ibn: "شبا",
                  sayahDeviation: "مغایرت شبا",
                }}
                rows={listRows}
                empty="ردیفی نیست"
                page={listPage}
                totalPages={listTotalPages}
                total={listTotal}
                loading={busy}
                onPageChange={(p) => {
                  setListPage(p);
                  void loadPersonList(p, true);
                }}
              />
            ) : (
              <p className="text-xs text-[var(--ink-soft)]">در حال بارگذاری پیش‌نویس…</p>
            )}
          </div>
          {isAdmin ? txnDoneStatus : null}
          {approved ? (
            <>
              <p className="text-sm leading-7">
                تراکنش <strong>#{trId}</strong> آماده است و در فهرست تراکنش‌های ارمغان قابل مشاهده
                است.
                {key2 ? (
                  <>
                    {" "}
                    فایل لیست: <span dir="ltr">{key2}</span>
                  </>
                ) : null}
              </p>
              <div className="flex flex-wrap gap-2">
                <Link href="/" className="btn btn-primary">
                  بازگشت به فهرست تراکنش ها
                </Link>
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={busy}
                  title="فاقد شبا و عدم تطبیق سیاح"
                  onClick={() => {
                    setStep("report");
                    void (async () => {
                      await loadReviewSummary();
                      await loadShebaDeviations(1, "report", {
                        refreshSayah: false,
                      });
                    })();
                  }}
                >
                  مغایرت شبا
                </button>
                <button type="button" className="btn btn-ghost" onClick={resetNew}>
                  تراکنش جدید
                </button>
                {canShowCancel ? (
                <button
                  type="button"
                  className="btn btn-danger btn-step-end"
                  disabled={busy || cancelBusy}
                  title="لغو ایمن — حتی پس از تایید"
                  onClick={() => void cancelTxn()}
                >
                  {cancelBusy ? <LoadingSpinner size="sm" inline /> : null}
                  لغو و حذف تراکنش
                </button>
                ) : null}
              </div>
            </>
          ) : (
            <div className="flex flex-wrap gap-2">
                <button type="button" className="btn btn-ghost" onClick={() => goToStep("moheb")}>
                قبلی
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy || !trId || payedRows <= 0 || !canApproveAccess}
                onClick={approve}
              >
                {busy ? <LoadingSpinner size="sm" inline /> : null}
                تایید و ارتقا
              </button>
              {canShowCancel ? (
              <button
                type="button"
                className="btn btn-danger btn-step-end"
                disabled={busy || cancelBusy}
                title="لغو ایمن — حذف محاسبه و هدر"
                onClick={() => void cancelTxn()}
              >
                {cancelBusy ? <LoadingSpinner size="sm" inline /> : null}
                لغو و حذف تراکنش
              </button>
              ) : null}
            </div>
          )}
          {approved ? (
            <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => goToStep("financial")}
                >
                  ادامه به مالی
                </button>
            </div>
          ) : null}
          {canShowCancel ? (
            <p className="text-[11px] text-[var(--ink-soft)] leading-5">
              لغو ایمن: ابتدا علامت لیست/بانک پاک می‌شود، سپس ردیف‌های محاسبه حذف و در
              نهایت هدر تراکنش پاک می‌گردد.
            </p>
          ) : null}
        </div>
      ) : null}

      {step === "diskette" ? (
        <div className="panel p-5 space-y-4">
          <h2 className="font-[family-name:var(--font-display)] text-2xl">دیسکت بانک</h2>
          <p className="text-sm text-[var(--ink-soft)] leading-7">
            دانلود دیسکت پیش‌نویس یارانه برای بررسی در سامانه محب. پس از محب، تایید انجام می‌شود.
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
              onClick={() =>
                openExportModal(
                  !approved && paySource === "draft" ? { draft: true } : undefined,
                )
              }
            >
              {exportBusy ? <LoadingSpinner size="sm" inline /> : null}
              {!approved && paySource === "draft" ? "دانلود پیش‌نویس" : "دانلود"}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => goToStep("moheb")}
            >
              ادامه به سامانه محب
            </button>
            {canShowCancel ? (
              <button
                type="button"
                className="btn btn-danger btn-step-end"
                disabled={busy || cancelBusy}
                title="لغو ایمن — حتی پس از تایید"
                onClick={() => void cancelTxn()}
              >
                {cancelBusy ? <LoadingSpinner size="sm" inline /> : null}
                لغو و حذف تراکنش
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {step === "moheb" ? (
        <div className="space-y-3">
          <MohebReturnStep
            family="yarane"
            trId={trId}
            confirmLabel={approved ? "ادامه به تایید ذی‌حساب" : "نوشتن در جدول اصلی"}
            confirmBlocked={busy || !trId || (!approved && !canApproveAccess)}
            confirmWritesToMain={!approved}
            requirePartitionRecheck={!approved}
            deferLiveExclude
            onPrev={() => goToStep("report")}
            onNext={() => (approved ? goToStep("zihesab") : void approve())}
            onPaymentRowsChanged={refreshPaymentRowsFromServer}
            downloadButton={
              showDraftDownloadBtn || canDownloadDiskette ? (
                <button
                  type="button"
                  className={`btn btn-ghost${showDraftDownloadBtn && !canDownloadDraftAccess ? " opacity-50" : ""}`}
                  disabled={exportBusy}
                  onClick={() =>
                    openExportModal(
                      !approved && paySource === "draft" ? { draft: true } : undefined,
                    )
                  }
                >
                  {exportBusy ? <LoadingSpinner size="sm" inline /> : null}
                  دانلود پیش‌نویس
                </button>
              ) : null
            }
            cancelButton={
              canShowCancel ? (
                <button
                  type="button"
                  className="btn btn-danger btn-step-end"
                  disabled={busy || cancelBusy}
                  onClick={() => void cancelTxn()}
                >
                  {cancelBusy ? <LoadingSpinner size="sm" inline /> : null}
                  لغو و حذف تراکنش
                </button>
              ) : null
            }
          />
        </div>
      ) : null}

      {step === "zihesab" ? (
        <div className="panel p-5 space-y-4">
          <h2 className="font-[family-name:var(--font-display)] text-2xl">تایید ذی‌حساب</h2>
          <p className="text-sm text-[var(--ink-soft)] leading-7">
            ردیف‌هایی که در سامانه محب کنار گذاشته شده‌اند و علت آن‌ها را ببینید.
            مانده محاسبه پس از این کنارگذاری، مبلغ قابل پرداخت است.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn btn-ghost" onClick={() => goToStep("moheb")}>
              قبلی
            </button>
            {zihesabApproved ? (
              <button type="button" className="btn btn-ghost btn-step-continue" onClick={() => goToStep("letterSend")}>
                ادامه به ارسال نامه
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy || !trId || !canApproveAccess}
                onClick={() => void approveZihesab()}
              >
                تایید ذی‌حساب
              </button>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="rounded-xl border border-[var(--line)] p-3">
              <div className="text-xs text-[var(--ink-soft)]">مراکز برگشتی محب</div>
              <div className="font-semibold mt-1">
                {new Set(
                  zihesabRows
                    .map((row) => String(row.centerId || row.supplyOrCenter || "").trim())
                    .filter(Boolean),
                ).size.toLocaleString("fa-IR")}
              </div>
            </div>
            <div className="rounded-xl border border-[var(--line)] p-3">
              <div className="text-xs text-[var(--ink-soft)]">ردیف‌های حذف شده</div>
              <div className="font-semibold mt-1">{(zihesabSummary?.excludedRows ?? zihesabRows.length).toLocaleString("fa-IR")}</div>
            </div>
            <div className="rounded-xl border border-[var(--line)] p-3">
              <div className="text-xs text-[var(--ink-soft)]">مبلغ برگشتی از محب</div>
              <div className="font-semibold mt-1">{(zihesabSummary?.excludedMoney ?? 0).toLocaleString("fa-IR")}</div>
            </div>
            <div className="rounded-xl border border-[var(--line)] p-3">
              <div className="text-xs text-[var(--ink-soft)]">ردیف دیسکت بانکی</div>
              <div className="font-semibold mt-1">{(zihesabSummary?.payableRows ?? 0).toLocaleString("fa-IR")}</div>
            </div>
            <div className="rounded-xl border border-[var(--line)] p-3">
              <div className="text-xs text-[var(--ink-soft)]">مبلغ کل دیسکت</div>
              <div className="font-semibold mt-1">{(zihesabSummary?.payableMoney ?? 0).toLocaleString("fa-IR")}</div>
            </div>
          </div>
          <div className="rounded-xl border border-[var(--line)] p-3">
            <div className="text-xs text-[var(--ink-soft)]">کاهش خطا با کمک سیاح</div>
            <div className="font-semibold mt-1">
              {zihesabSummary ? `${(zihesabSummary.sayahReduction ?? 0).toLocaleString("fa-IR")}٪` : "…"}
            </div>
            <div className="text-xs text-[var(--ink-soft)] mt-1">
              مراکز متمایز: {zihesabSummary ? (zihesabSummary.sayahFixedCenters ?? 0).toLocaleString("fa-IR") : "…"}
            </div>
            <div className="text-xs text-[var(--ink-soft)] mt-1 leading-6">
              {zihesabSummary
                ? `${(zihesabSummary.sayahPrevented ?? 0).toLocaleString("fa-IR")} مغایرت سیاح رفع‌شده در برگشتی محب نیامد. اگر رفع نمی‌شد، ${(zihesabSummary.sayahPotential ?? 0).toLocaleString("fa-IR")} مورد ممکن بود برگردد.`
                : "در حال خواندن…"}
            </div>
            <div className="text-xs text-[var(--ink-soft)] mt-1 leading-6">
              اگر سیاح اضافه نمی‌شد، این مبلغ قابل پرداخت نبود: {zihesabSummary ? (zihesabSummary.sayahFixedPayableMoney ?? 0).toLocaleString("fa-IR") : "…"}
            </div>
            <div className="text-xs text-[var(--ink-soft)] mt-1 leading-6">
              با رفع خطای سیاح، این مبلغ قابل پرداخت شد: {zihesabSummary ? (zihesabSummary.sayahFixedPayableMoney ?? 0).toLocaleString("fa-IR") : "…"}
            </div>
          </div>
          <div className="space-y-2">
            <h3 className="text-sm font-semibold">ردیف‌های کنارگذاشته‌شده</h3>
            <div className="requests-table moheb-grid w-full border border-[var(--line)] rounded-xl overflow-x-auto">
              <table className="data text-xs">
                <thead>
                  <tr>
                    <th>مرکز</th>
                    <th>شبا</th>
                    <th>مبلغ</th>
                    <th>وضعیت</th>
                    <th>مسئول اقدام</th>
                    <th>تماس مسئول اقدام</th>
                    <th>علت</th>
                  </tr>
                </thead>
                <tbody>
                  {zihesabRows.slice((zihesabPage - 1) * 10, zihesabPage * 10).map((row, index) => (
                    <tr key={`${row.returnId || index}`}>
                      <td>{row.supplyOrCenter || "—"}</td>
                      <td dir="ltr">{row.sheba || "—"}</td>
                      <td>{row.money == null ? "—" : Number(row.money).toLocaleString("fa-IR")}</td>
                      <td>حذف از دیسکت بانکی تا علت دقیق مشخص شود</td>
                      <td>{zihesabOwners || "—"}</td>
                      <td dir="ltr">{zihesabOwnerContacts || "—"}</td>
                      <td>{[row.errorText, row.resolveNote].filter(Boolean).join(" · ") || "—"}</td>
                    </tr>
                  ))}
                  {!zihesabRows.length ? (
                    <tr>
                      <td colSpan={7}>ردیفی کنار گذاشته نشده است</td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
            {zihesabRows.length ? (
              <TablePager
                page={Math.min(zihesabPage, Math.max(1, Math.ceil(zihesabRows.length / 10)))}
                totalPages={Math.max(1, Math.ceil(zihesabRows.length / 10))}
                total={zihesabRows.length}
                pageSize={10}
                onPageChange={setZihesabPage}
              />
            ) : null}
          </div>
        </div>
      ) : null}

      {step === "letterSend" ? (
        <div className="panel p-5 space-y-4">
          <h2 className="font-[family-name:var(--font-display)] text-2xl">ارسال نامه</h2>
          <p className="text-sm text-[var(--ink-soft)] leading-7">
            پس از تایید ذی‌حساب، نامه پرداخت با خلاصه محل تأمین و مبلغ قابل دانلود است.
            دیسکت همین مرحله با اصلاحات پیش‌پردازش و سیاح قابل دانلود است.
          </p>
          <div className="flex flex-wrap gap-2 items-center">
            <button type="button" className="btn btn-ghost" onClick={() => goToStep("zihesab")}>
              قبلی
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!canDownloadDiskette || exportBusy}
              onClick={() => openExportModal()}
            >
              {exportBusy ? <LoadingSpinner size="sm" inline /> : null}
              دانلود
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={!trId || exportBusy}
              onClick={() => {
                if (!trId) return;
                void import("@/lib/browser-download").then(({ downloadUrlAsFile }) =>
                  downloadUrlAsFile(
                    `/api/wizard/yarane/letter?trId=${trId}`,
                    `yarane-letter-${trId}.docx`,
                  ),
                );
              }}
            >
              دانلود نامه
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-step-continue"
              onClick={() => goToStep("readyPay")}
            >
              ادامه
            </button>
          </div>
        </div>
      ) : null}

      {step === "readyPay" || step === "financial" ? (
        <div className="panel p-5 space-y-4">
          <h2 className="font-[family-name:var(--font-display)] text-2xl">آماده پرداخت</h2>
          <p className="text-sm text-[var(--ink-soft)] leading-7">
            تراکنش تایید شده و برگشتی‌های محب از پرداخت کنار گذاشته شده‌اند. دیسکت و سند مالی را از اینجا بگیرید.
          </p>
          <div className="flex flex-wrap gap-2 items-center">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => goToStep("letterSend")}
            >
              قبلی
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={!canDownloadDiskette || exportBusy}
              onClick={() => openExportModal()}
            >
              {exportBusy ? <LoadingSpinner size="sm" inline /> : null}
              دانلود
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!trId || exportBusy || payedRows <= 0}
              onClick={() => {
                if (!trId) return;
                setExportFromDraft(false);
                requestDiskettePartition("financial-doc", "all", {
                  draft: false,
                });
              }}
            >
              {exportBusy ? <LoadingSpinner size="sm" inline /> : null}
              دانلود سند مالی
            </button>
            <Link href="/" className="btn btn-ghost">
              بازگشت به فهرست
            </Link>
            {canShowCancel ? (
              <button
                type="button"
                className="btn btn-danger btn-step-end"
                disabled={busy || cancelBusy}
                title="لغو ایمن — حتی پس از تایید"
                onClick={() => void cancelTxn()}
              >
                {cancelBusy ? <LoadingSpinner size="sm" inline /> : null}
                لغو و حذف تراکنش
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
      </>
      )}

    </div>
  );
}
