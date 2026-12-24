"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { FaDataTable } from "@/components/FaDataTable";
import { LoadingBlock, LoadingSpinner } from "@/components/LoadingSpinner";
import { PersianDatePicker } from "@/components/PersianDatePicker";
import { MostamariDisketteDownloadDialog } from "@/components/MostamariDisketteDownloadDialog";
import { MostamariPersonReportTable } from "@/components/MostamariPersonReportTable";
import { MostamariMultiSupplyReportTable } from "@/components/MostamariMultiSupplyReportTable";
import { MohebReturnStep } from "@/components/MohebReturnStep";
import type { MostamariMultiSupplyReport } from "@/lib/lab/mostamari-multi-supply-report";
import { YaraneShebaReviewPanel } from "@/components/YaraneShebaReviewPanel";
import {
  OpenSupplyTxnModal,
  type OpenSupplyTxnView,
} from "@/components/OpenSupplyTxnModal";
import { rememberWizardStep } from "@/lib/wizard/resume-step";
import { downloadRowsAsXlsx } from "@/lib/client/download-xlsx";
import { UiSelect } from "@/components/UiSelect";
import type { MostamariPersonReportResult } from "@/lib/lab/mostamari-person-report";
import {
  MOSTAMARI_TYPES,
  getMostamariType,
  inferMostamariTypeFromKy,
  inferMostamariTypeFromTitle,
  mostamariTypeSelectLabel,
  inferMostamariStep,
  nextPipelineStep,
  normalizeMostamariStep,
  parseMostamariTypeIdsFromText,
  recoverMostamariMultiTypes,
  pipelineForType,
  pipelineForTypes,
  prevPipelineStep,
  stepIndexInPipeline,
  type MostamariStepId,
  type MostamariTypeId,
} from "@/lib/mostamari/types";
import {
  isoToShamsi,
  jalaliYearMonth,
  jalaliYearMonthFromIso,
  JALALI_MONTHS_FA,
} from "@/lib/shamsi";
import {
  MOSTAMARI_OPS_LIST_COLS,
  MOSTAMARI_OPS_LIST_COL_FA,
} from "@/lib/mostamari/ops-list-cols";
import {
  MOSTAMARI_EXPORT_FORMATS,
  MOSTAMARI_EXPORT_IBN_SCOPES,
  suggestMostamariExport,
  type MostamariExportFormat,
  type MostamariExportIbnScope,
} from "@/lib/mostamari/export-formats";
import { defaultMostamariTxnTitle } from "@/lib/format";
function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Default Year=YYYYMM from today’s Jalali calendar (editable). */
function defaultYearMonth(isoHint?: string | null) {
  if (isoHint) {
    const fromTxn = jalaliYearMonthFromIso(isoHint);
    if (fromTxn) return fromTxn;
  }
  return jalaliYearMonth();
}

function toIsoDate(value: unknown): string | null {
  if (value == null || value === "") return null;
  const s = String(value).trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  const y = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${mo}-${day}`;
}

function NavButtons(props: {
  onPrev?: () => void;
  onNext?: () => void;
  nextLabel?: string;
  nextDisabled?: boolean;
  /** Primary step action in the same group (e.g. اجرای محاسبه / بارگذاری گزارش). */
  actionLabel?: string;
  onAction?: () => void;
  actionDisabled?: boolean;
  actionPrimary?: boolean;
  optional?: boolean;
  onSkip?: () => void;
  skipLabel?: string;
  /** Disables controls (no spinner). Prefer actionBusy for action spinner only. */
  busy?: boolean;
  /** Spinner only on the action button — avoids fake loading on قبلی/ادامه. */
  actionBusy?: boolean;
  homeHref?: string;
  homeLabel?: string;
  children?: ReactNode;
  /** Extra classes on the group row (default keeps full width). */
  className?: string;
}) {
  /** Explicit actionPrimary wins; otherwise action is primary only when there is no «ادامه». */
  const actionBtnPrimary =
    props.actionPrimary === true ||
    (props.actionPrimary !== false && !props.onNext && !!props.onAction);
  const locked = !!props.busy || !!props.actionBusy;
  const showActionSpinner = !!props.actionBusy;

  return (
    <div
      className={
        props.className || "flex flex-wrap items-center gap-2 w-full"
      }
      role="group"
    >
      {props.onPrev ? (
        <button
          type="button"
          className="btn btn-ghost"
          disabled={locked}
          onClick={props.onPrev}
        >
          قبلی
        </button>
      ) : null}
      {props.optional && props.onSkip ? (
        <button
          type="button"
          className="btn btn-ghost"
          disabled={locked}
          onClick={props.onSkip}
        >
          {props.skipLabel || "رد شدن از مرحله اختیاری"}
        </button>
      ) : null}
      {props.actionLabel && props.onAction ? (
        <button
          type="button"
          className={actionBtnPrimary ? "btn btn-primary" : "btn btn-ghost"}
          disabled={props.actionDisabled || locked}
          onClick={props.onAction}
        >
          {showActionSpinner ? <LoadingSpinner size="sm" inline /> : null}
          {props.actionLabel}
        </button>
      ) : null}
      {props.homeHref ? (
        <Link href={props.homeHref} className="btn btn-ghost">
          {props.homeLabel || "بازگشت به فهرست"}
        </Link>
      ) : null}
      {props.onNext ? (
        <button
          type="button"
          className={actionBtnPrimary ? "btn btn-ghost" : "btn btn-primary"}
          disabled={props.nextDisabled || locked}
          onClick={props.onNext}
        >
          {props.nextLabel || "ادامه"}
        </button>
      ) : null}
      {/* Trailing slot — last in DOM = visual left in RTL button groups */}
      {props.children ? (
        <span className="ms-auto inline-flex items-center gap-2">{props.children}</span>
      ) : null}
    </div>
  );
}

const PAGE_SIZE_OPTIONS = [10, 25, 50] as const;

export function MostamariWizard() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlTrId = Number(searchParams.get("trId") || 0) || null;
  const urlType = (searchParams.get("type") || "") as MostamariTypeId | "";
  const urlKy = (searchParams.get("ky") || "").trim();
  const urlStepRaw = (searchParams.get("step") || "").trim() as MostamariStepId | "";

  const inferredFromKy = inferMostamariTypeFromKy(urlKy)?.id || "";

  /** Prefer ?step=… so create→sayah survives URL remount; never default existing trId to calculate. */
  const [step, setStep] = useState<MostamariStepId>(() => {
    const normalized = normalizeMostamariStep(urlStepRaw);
    if (normalized) return normalized;
    return urlTrId ? "type" : "family";
  });
  const [typeId, setTypeId] = useState<MostamariTypeId | "">(
    urlType || inferredFromKy || "",
  );
  /** Multi-select on type step (yarane-style). Primary = typeId = first. */
  const [selectedTypeIds, setSelectedTypeIds] = useState<MostamariTypeId[]>(
    () => {
      const typesQ = (searchParams.get("types") || "")
        .split(/[,،\s]+/)
        .map((s) => s.trim())
        .filter((s): s is MostamariTypeId => !!getMostamariType(s));
      if (typesQ.length) return typesQ;
      const one = urlType || inferredFromKy;
      return one && getMostamariType(one) ? [one as MostamariTypeId] : [];
    },
  );
  const [createConfirmOpen, setCreateConfirmOpen] = useState(false);
  const [openSupplyTxn, setOpenSupplyTxn] = useState<OpenSupplyTxnView | null>(null);
  /** ACL-filtered types from API — empty until /me or wizard meta loads. */
  const [allowedTypes, setAllowedTypes] = useState<typeof MOSTAMARI_TYPES>([]);
  const [typesAclReady, setTypesAclReady] = useState(false);
  const [canCreateAccess, setCanCreateAccess] = useState(true);
  const [canApproveAccess, setCanApproveAccess] = useState(true);
  const [zihesabApproved, setZihesabApproved] = useState(true);
  const [zihesabRows, setZihesabRows] = useState<Array<Record<string, unknown>>>([]);
  /** ACL: تنظیمات دسترسی → دانلود دیسکت */
  const [canDownloadDisketteAccess, setCanDownloadDisketteAccess] =
    useState(true);
  /** ACL: تنظیمات دسترسی → دانلود پیش‌نویس (دیسکت قبل از تایید) */
  const [canDownloadDraftAccess, setCanDownloadDraftAccess] = useState(false);
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(todayIso());
  const [trId, setTrId] = useState<number | null>(urlTrId);
  const [yearMonth, setYearMonth] = useState(defaultYearMonth());
  const [peerTrId, setPeerTrId] = useState("");
  const [busy, setBusy] = useState(false);
  /** Separate so cancel btn doesn't spin on other actions. */
  const [cancelBusy, setCancelBusy] = useState(false);
  /** Panel-local work (e.g. سیاح) — locks step nav without hijacking other button spinners. */
  const [panelBusy, setPanelBusy] = useState(false);
  const [loadingTxn, setLoadingTxn] = useState(!!urlTrId);
  const txnOpened = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [labOk, setLabOk] = useState(false);
  /** PAYDISK_CALC_DRAFT — next calculate writes preview tables. */
  const [calcDraft, setCalcDraft] = useState(false);
  /** Where this txn’s current pay rows live (not the env flag). */
  const [paySource, setPaySource] = useState<"live" | "draft" | "none">("none");
  const [db, setDb] = useState("");
  const [payedRows, setPayedRows] = useState(0);
  const [ky, setKy] = useState<string | null>(null);
  const [listToken, setListToken] = useState<string | null>(null);
  const [mohebMismatchCount, setMohebMismatchCount] = useState<number | null>(null);
  const [bankToken, setBankToken] = useState<string | null>(null);
  const [approved, setApproved] = useState(false);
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
      payedRows?: number;
      approved?: boolean;
      peopleList?: boolean;
      bankDisk?: boolean;
      ky?: string | null;
      year?: string | null;
      typeTitleFa?: string | null;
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
  /** Peer txn with OLD saved rows — assert new SP dry-run vs that snapshot. */
  const [assertPeerTrId, setAssertPeerTrId] = useState("10801");
  const [assertBusy, setAssertBusy] = useState(false);
  const [assertError, setAssertError] = useState<string | null>(null);
  const [assertResult, setAssertResult] = useState<{
    messageFa?: string;
    noteFa?: string;
    driftNote?: string | null;
    allMatch?: boolean;
    coreSpMatchesSaved?: boolean;
    mismatchCount?: number;
    peerTrId?: number;
    peer?: {
      title?: string | null;
      ky?: string | null;
      typeTitleFa?: string | null;
    };
    diffs?: Array<{
      field: string;
      labelFa: string;
      newSp: string;
      saved: string;
      match: boolean;
    }>;
  } | null>(null);
  /** Draft ↔ live for this TrId (correct post-promote check). */
  const [draftCmpBusy, setDraftCmpBusy] = useState(false);
  const [draftCmpError, setDraftCmpError] = useState<string | null>(null);
  const [draftCmpResult, setDraftCmpResult] = useState<{
    messageFa?: string;
    noteFa?: string;
    allMatch?: boolean;
    diffs?: Array<{
      field: string;
      labelFa: string;
      draft: string;
      live: string;
      match: boolean;
    }>;
  } | null>(null);
  const [moneyHist, setMoneyHist] = useState<Array<{ cnt: number; Money: number }>>([]);
  const [aliveHist, setAliveHist] = useState<Array<{ cnt: number; Money: number }>>([]);
  const [familyMoneyReport, setFamilyMoneyReport] = useState<
    Array<{
      familyBucket: number;
      familyLabel: string;
      cnt: number;
      Money: number;
      totalMoney: number;
    }>
  >([]);
  const [personReport, setPersonReport] =
    useState<MostamariPersonReportResult | null>(null);
  const [multiSupplyReport, setMultiSupplyReport] =
    useState<MostamariMultiSupplyReport | null>(null);
  const [familyAliveTotal, setFamilyAliveTotal] = useState(0);
  const [familyMoneyGrandTotal, setFamilyMoneyGrandTotal] = useState(0);
  const [deadCount, setDeadCount] = useState(0);
  const [deadMoneySum, setDeadMoneySum] = useState(0);
  /** Ops IsDead=0 filter for base-pension Excel report (slower). */
  const [familyAliveOnly, setFamilyAliveOnly] = useState(false);
  /** Calculate-step progress (SP is opaque — mix row probe + time estimate). */
  const [calcPct, setCalcPct] = useState(0);
  const [calcElapsed, setCalcElapsed] = useState(0);
  const [calcRows, setCalcRows] = useState<number | null>(null);
  const [calcRunning, setCalcRunning] = useState(false);
  const calcAbort = useRef<AbortController | null>(null);
  /** Approve promote (~1.5M INSERT) runs in background — poll until Ky set. */
  const [approveRunning, setApproveRunning] = useState(false);
  const [approvePct, setApprovePct] = useState(0);
  const [approveElapsed, setApproveElapsed] = useState(0);
  const [approveRows, setApproveRows] = useState<number | null>(null);
  const [ibnRows, setIbnRows] = useState<Record<string, unknown>[]>([]);
  const [listRows, setListRows] = useState<Record<string, unknown>[]>([]);
  const [listPage, setListPage] = useState(1);
  const [listPageSize, setListPageSize] = useState(10);
  const [listTotalPages, setListTotalPages] = useState(1);
  const [listTotal, setListTotal] = useState(0);
  const [listTotalExact, setListTotalExact] = useState(false);
  const [listCountBusy, setListCountBusy] = useState(false);
  const listCountSeq = useRef(0);
  const [listLoading, setListLoading] = useState(false);
  /** Download diskette enabled only after a successful «بارگذاری لیست». */
  const [listLoaded, setListLoaded] = useState(false);
  const [exportFormat, setExportFormat] =
    useState<MostamariExportFormat>("moheb-xlsx");
  const [exportBusy, setExportBusy] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [mohebWriteOpen, setMohebWriteOpen] = useState(false);
  const [mohebPaySummary, setMohebPaySummary] = useState<{
    unresolvedCount: number;
    unresolvedMoney: number;
    excludedRows: number;
    excludedMoney: number;
    payableRows: number;
    payableMoney: number;
  } | null>(null);
  const mohebWriteConfirmed = useRef(false);
  const [bankModalOpen, setBankModalOpen] = useState(false);
  const [ibnChecked, setIbnChecked] = useState(false);
  const [ibnPage, setIbnPage] = useState(1);
  const [missingPage, setMissingPage] = useState(1);
  const [pairOnlyA, setPairOnlyA] = useState<Record<string, unknown>[]>([]);
  const [pairOnlyB, setPairOnlyB] = useState<Record<string, unknown>[]>([]);
  const [pairMoney, setPairMoney] = useState<Record<string, unknown>[]>([]);
  const [missingIbn, setMissingIbn] = useState<Record<string, unknown>[]>([]);
  const [missingIbnQueried, setMissingIbnQueried] = useState(false);
  const [skipped, setSkipped] = useState<Partial<Record<MostamariStepId, boolean>>>({});
  const [isAdmin, setIsAdmin] = useState(false);
  /** Exclusive highlight on pay-list toolbar (only one primary at a time). */
  const [listActionActive, setListActionActive] = useState<
    "load" | "download" | null
  >(null);
  /** Exclusive highlight on bank-prep toolbar. */
  const [bankActionActive, setBankActionActive] = useState<
    "missing-ibn" | "download" | null
  >(null);
  /** CBI Sayah Sheba↔NID gate (before calculate). */
  const [sayahChecked, setSayahChecked] = useState(false);
  const [sayahGateOk, setSayahGateOk] = useState(false);
  const [preprocessSaved, setPreprocessSaved] = useState(false);

  const selectedTypes = useMemo(
    () =>
      selectedTypeIds
        .map((id) => getMostamariType(id))
        .filter((t): t is NonNullable<typeof t> => !!t),
    [selectedTypeIds],
  );
  const selectedType = useMemo(
    () => selectedTypes[0] || (typeId ? getMostamariType(typeId) : null),
    [selectedTypes, typeId],
  );
  const pipeline = useMemo(
    () =>
      selectedTypeIds.length > 1
        ? pipelineForTypes(selectedTypeIds)
        : pipelineForType(typeId || selectedTypeIds[0] || null),
    [selectedTypeIds, typeId],
  );

  useEffect(() => {
    const primary = selectedTypeIds[0] || "";
    if (primary && primary !== typeId) setTypeId(primary);
    if (!selectedTypeIds.length && typeId) setTypeId("");
  }, [selectedTypeIds, typeId]);
  const idx = stepIndexInPipeline(pipeline, step);
  const currentStep = pipeline[idx] || pipeline[0];
  const isLastStep =
    pipeline.length > 0 && step === pipeline[pipeline.length - 1]?.id;
  const exportAdvice = useMemo(
    () => suggestMostamariExport(listTotal),
    [listTotal],
  );

  /** Existing or already-calculated transactions: title/period are read-only. */
  /** Existing txn: type/title/date are fixed after create — no edit from step 1. */
  const txnCreated = !!trId;
  /** Status/copy for rows already present — draft only if this txn’s rows are in Draft. */
  const hasDraftRows = paySource === "draft";
  const hasLiveRows = paySource === "live";
  // Diskette is checked in Moheb before approve, so draft download is allowed
  // with either «دانلود پیش‌نویس» or «دانلود دیسکت».
  const canDownloadDiskette =
    !!trId &&
    (hasDraftRows || hasLiveRows || payedRows > 0) &&
    (approved
      ? canDownloadDisketteAccess
      : canDownloadDraftAccess || canDownloadDisketteAccess);
  /** After approve, prior write steps must not re-run calc / redefine. */
  const approvedLocked = approved || ky === "CANCELLED";
  const defineFieldsLocked =
    txnCreated || payedRows > 0 || approvedLocked;
  /** Draft mode + live already written → calculate runs as dry-run (no Draft write). */
  const calcIsDryRunOnly = calcDraft && hasLiveRows;
  const alreadyCalculated =
    hasDraftRows || hasLiveRows || (!calcDraft && payedRows > 0);
  const listColumnTitlesFa: Record<string, string> = {
    ...MOSTAMARI_OPS_LIST_COL_FA,
    payStatus: "وضعیت پرداخت",
    holdReason: "علت عدم پرداخت",
    holdId: "شناسه برگشتی",
  };
  /** Block قبلی/ادامه/stepper while any long action runs — leaving the step aborts UX mid-flight. */
  const navLocked =
    busy ||
    calcRunning ||
    approveRunning ||
    panelBusy ||
    listLoading ||
    exportBusy ||
    draftCmpBusy ||
    compareBusy ||
    assertBusy;

  async function runCompare() {
    if (!trId) return;
    setCompareBusy(true);
    setCompareError(null);
    setCompareOpen(true);
    try {
      const res = await fetch(
        `/api/wizard/mostamari?action=compare&trId=${trId}`,
      );
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setCompareResult(null);
        setCompareError(data.message || "مقایسه ناموفق");
        return;
      }
      setCompareResult(data);
      if (typeof data.done?.payedRows === "number") {
        setPayedRows(Number(data.done.payedRows) > 0 ? 1 : 0);
        if (!listTotalExact && Number(data.done.payedRows) > 0) {
          setListTotal(Number(data.done.payedRows));
        }
      }
    } catch {
      setCompareResult(null);
      setCompareError("خطای شبکه در مقایسه");
    } finally {
      setCompareBusy(false);
    }
  }

  async function runSpAssert() {
    if (!trId) return;
    const peer = Number(String(assertPeerTrId).replace(/\D/g, ""));
    if (!peer) {
      setAssertError("شماره تراکنش نمونه را وارد کنید (مثلاً ۱۰۸۰۱)");
      setCompareOpen(true);
      return;
    }
    setAssertBusy(true);
    setAssertError(null);
    setCompareOpen(true);
    try {
      const typeQ = typeId ? `&typeId=${encodeURIComponent(typeId)}` : "";
      const res = await fetch(
        `/api/wizard/mostamari?action=assert-sp&trId=${trId}&peerTrId=${peer}${typeQ}`,
      );
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setAssertResult(null);
        setAssertError(data.message || "سنجش SP ناموفق");
        return;
      }
      setAssertResult(data);
    } catch {
      setAssertResult(null);
      setAssertError("خطای شبکه در سنجش SP");
    } finally {
      setAssertBusy(false);
    }
  }

  async function runDraftVsLive() {
    if (!trId) return;
    setDraftCmpBusy(true);
    setDraftCmpError(null);
    setCompareOpen(true);
    try {
      const res = await fetch(
        `/api/wizard/mostamari?action=compare-draft&trId=${trId}`,
      );
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setDraftCmpResult(null);
        setDraftCmpError(data.message || "مقایسه پیش‌نویس ناموفق");
        return;
      }
      setDraftCmpResult(data);
    } catch {
      setDraftCmpResult(null);
      setDraftCmpError("خطای شبکه در مقایسه پیش‌نویس");
    } finally {
      setDraftCmpBusy(false);
    }
  }

  const hasPeopleListDone = !!(listToken && String(listToken).trim());
  const hasBankDone = !!(bankToken && String(bankToken).trim());
  const calcDone =
    payedRows > 0 ||
    listLoaded ||
    listTotal > 0 ||
    !!(compareResult?.done?.calculated);
  const txnDoneStatus =
    trId != null ? (
      <div className="rounded-xl border border-[var(--line)] bg-[var(--paper)] p-3 space-y-3">
        <div className="text-sm font-semibold">وضعیت تراکنش</div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
          <div className="rounded-lg border border-[var(--line)] bg-white px-2.5 py-2">
            <div className="text-[var(--ink-soft)]">محاسبه</div>
            <div className="font-semibold mt-0.5">
              {calcDone
                ? listTotalExact || compareResult?.done?.payedRows
                  ? `${Number(
                      compareResult?.done?.payedRows || listTotal,
                    ).toLocaleString("fa-IR")} ردیف`
                  : "انجام شده"
                : "انجام نشده"}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--line)] bg-white px-2.5 py-2">
            <div className="text-[var(--ink-soft)]">تایید</div>
            <div className="font-semibold mt-0.5">
              {approved || ky || yearMonth
                ? `${ky || "—"} / ${yearMonth || "—"}`
                : "انجام نشده"}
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
        {isAdmin ? (
          <>
        <div className="flex flex-wrap gap-2 items-center">
          <button
            type="button"
            className="btn btn-primary text-xs"
            disabled={draftCmpBusy || !trId}
            onClick={() => void runDraftVsLive()}
          >
            {draftCmpBusy ? <LoadingSpinner size="sm" inline /> : null}
            مقایسه پیش‌نویس ↔ درج‌شده در DB
          </button>
        </div>
        <div className="flex flex-wrap gap-2 items-center border-t border-[var(--line)] pt-3">
          <button
            type="button"
            className="btn btn-ghost text-xs"
            disabled={compareBusy || !trId}
            onClick={() => void runCompare()}
          >
            {compareBusy ? <LoadingSpinner size="sm" inline /> : null}
            مقایسه با سند عملیات
          </button>
        </div>
        <div className="flex flex-wrap gap-2 items-end border-t border-[var(--line)] pt-3">
          <div className="field max-w-[9rem]">
            <label htmlFor="assert-peer-tr">تراکنش نمونه (اختیاری)</label>
            <input
              id="assert-peer-tr"
              dir="ltr"
              value={assertPeerTrId}
              onChange={(e) =>
                setAssertPeerTrId(e.target.value.replace(/\D/g, ""))
              }
              placeholder="10801"
            />
          </div>
          <button
            type="button"
            className="btn btn-ghost text-xs"
            disabled={assertBusy || !trId}
            onClick={() => void runSpAssert()}
          >
            {assertBusy ? <LoadingSpinner size="sm" inline /> : null}
            سنجش با تراکنش نمونه
          </button>
        </div>
          </>
        ) : null}
        {isAdmin && compareOpen ? (
          <div className="rounded-xl border border-[var(--line)] bg-white p-3 space-y-3 text-xs">
            {draftCmpError ? (
              <p className="text-[var(--bad)]">{draftCmpError}</p>
            ) : draftCmpBusy ? (
              <p className="text-[var(--ink-soft)]">در حال مقایسه پیش‌نویس ↔ زنده…</p>
            ) : draftCmpResult ? (
              <>
                <p
                  className={
                    draftCmpResult.allMatch
                      ? "text-[var(--brand)] font-semibold"
                      : "text-[var(--bad)] font-semibold"
                  }
                >
                  {draftCmpResult.messageFa}
                </p>
                {draftCmpResult.noteFa ? (
                  <p className="text-[var(--ink-soft)]">{draftCmpResult.noteFa}</p>
                ) : null}
                {(draftCmpResult.diffs || []).length > 0 ? (
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="text-right border-b border-[var(--line)]">
                        <th className="py-1">فیلد</th>
                        <th className="py-1">پیش‌نویس</th>
                        <th className="py-1">درج‌شده (live)</th>
                        <th className="py-1">وضعیت</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(draftCmpResult.diffs || []).map((d) => (
                        <tr key={d.field} className="border-b border-[var(--line)]">
                          <td className="py-1">{d.labelFa}</td>
                          <td className="py-1" dir="ltr">
                            {d.draft}
                          </td>
                          <td className="py-1" dir="ltr">
                            {d.live}
                          </td>
                          <td className="py-1">
                            {d.match ? "✓" : "✗"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
              </>
            ) : null}
            {compareError ? (
              <p className="text-[var(--bad)]">{compareError}</p>
            ) : compareBusy ? (
              <p className="text-[var(--ink-soft)]">در حال مقایسه با سند…</p>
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

            {assertError ? (
              <p className="text-[var(--bad)] border-t border-[var(--line)] pt-2">
                {assertError}
              </p>
            ) : assertBusy ? (
              <p className="text-[var(--ink-soft)] border-t border-[var(--line)] pt-2">
                در حال سنجش SP جدید با ذخیره‌شده…
              </p>
            ) : assertResult ? (
              <div className="border-t border-[var(--line)] pt-2 space-y-2">
                <p
                  className={
                    assertResult.coreSpMatchesSaved || assertResult.allMatch
                      ? "text-[var(--brand)] font-semibold"
                      : "text-[var(--accent)] font-semibold"
                  }
                >
                  {assertResult.messageFa}
                </p>
                <p className="text-[var(--ink-soft)]">
                  نمونه #{assertResult.peerTrId}
                  {assertResult.peer?.title
                    ? ` — ${assertResult.peer.title}`
                    : ""}
                  {assertResult.peer?.typeTitleFa
                    ? ` · ${assertResult.peer.typeTitleFa}`
                    : ""}
                  {assertResult.peer?.ky ? ` · Ky=${assertResult.peer.ky}` : ""}
                </p>
                {assertResult.noteFa ? (
                  <p className="text-[var(--ink-soft)] leading-5">
                    {assertResult.noteFa}
                  </p>
                ) : null}
                {assertResult.driftNote ? (
                  <p className="text-[#a15c00] leading-5">
                    {assertResult.driftNote}
                  </p>
                ) : null}
                <div className="overflow-auto">
                  <table className="data text-xs w-full">
                    <thead>
                      <tr>
                        <th>فیلد</th>
                        <th>SP جدید / جاری</th>
                        <th>ذخیره‌شده نمونه</th>
                        <th>نتیجه</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(assertResult.diffs || []).map((d) => (
                        <tr key={d.field}>
                          <td>{d.labelFa}</td>
                          <td className="wrap" dir="ltr">
                            {d.newSp}
                          </td>
                          <td className="wrap" dir="ltr">
                            {d.saved}
                          </td>
                          <td>{d.match ? "✓" : "≠"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    ) : null;

  function openExportModal() {
    openBankModal();
  }

  /** Start browser download immediately (streams to Downloads) — no waiting on full blob. */
  async function startDisketteDownload(
    format: MostamariExportFormat,
    ibnScope: MostamariExportIbnScope,
  ) {
    if (!canDownloadDiskette || !trId) return;
    const scopeLabel =
      MOSTAMARI_EXPORT_IBN_SCOPES.find((s) => s.id === ibnScope)?.labelFa ||
      ibnScope;
    const fmtLabel =
      MOSTAMARI_EXPORT_FORMATS.find((f) => f.id === format)?.labelFa || format;
    setExportModalOpen(false);
    setError(null);
    setExportBusy(true);
    setMsg(`دانلود «${fmtLabel}» (${scopeLabel}) شروع شد…`);
    const mohebXlsx = format === "moheb-xlsx";
    const url = `/api/wizard/mostamari/export?trId=${trId}&format=${encodeURIComponent(format)}&ibn=${encodeURIComponent(ibnScope)}${mohebXlsx ? "&bundle=zip&partSize=19500" : ""}`;
    const fallback = mohebXlsx
      ? `mostamari-moheb-${trId}-parts.zip`
      : format === "person-report"
        ? `mostamari-person-report-${trId}.xlsx`
        : `mostamari-paylist-${trId}.${format === "tsv" ? "tsv" : "csv"}`;
    try {
      const { downloadUrlAsFile } = await import("@/lib/browser-download");
      await downloadUrlAsFile(url, fallback);
      setMsg(`دانلود «${fmtLabel}» تمام شد — ${fallback}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setMsg(null);
    } finally {
      setExportBusy(false);
    }
  }

  function openBankModal() {
    if (!canDownloadDiskette) return;
    setBankActionActive("download");
    setBankModalOpen(true);
  }

  function goNext() {
    if (navLocked) return;
    const n = nextPipelineStep(pipeline, step);
    if (n) setStep(n);
  }
  function goPrev() {
    if (navLocked) return;
    let p = prevPipelineStep(pipeline, step);
    // Existing txn: skip locked type step when going back.
    if (p === "type" && txnCreated) {
      p = prevPipelineStep(pipeline, "type");
    }
    if (p) setStep(p);
  }
  function skipOptional() {
    setSkipped((s) => ({ ...s, [step]: true }));
    setMsg(`مرحله اختیاری «${currentStep?.label || step}» رد شد`);
    goNext();
  }

  const sortMostamariTypes = useCallback((list: typeof MOSTAMARI_TYPES) => {
    return [...list].sort((a, b) => {
      const sa = a.supplyLocationId ?? 0;
      const sb = b.supplyLocationId ?? 0;
      if (sa !== sb) {
        // Multi-supply (null) first, then by #id like یارانه
        if (!sa && sb) return -1;
        if (sa && !sb) return 1;
        return sa - sb;
      }
      return a.shortFa.localeCompare(b.shortFa, "fa");
    });
  }, []);

  const applyAllowedTypes = useCallback(
    (types: unknown, allowedIds: unknown) => {
      if (Array.isArray(types)) {
        const mapped = types
          .map((t) => {
            const id = String((t as { id?: string }).id || "") as MostamariTypeId;
            return getMostamariType(id);
          })
          .filter(Boolean) as typeof MOSTAMARI_TYPES;
        setAllowedTypes(sortMostamariTypes(mapped));
        setTypesAclReady(true);
        return;
      }
      if (Array.isArray(allowedIds)) {
        const set = new Set(allowedIds.map(String));
        setAllowedTypes(
          sortMostamariTypes(MOSTAMARI_TYPES.filter((t) => set.has(t.id))),
        );
        setTypesAclReady(true);
        return;
      }
      // null = unrestricted (admin / pre-ACL)
      if (allowedIds === null) {
        setAllowedTypes(sortMostamariTypes([...MOSTAMARI_TYPES]));
        setTypesAclReady(true);
      }
    },
    [sortMostamariTypes],
  );

  useEffect(() => {
    if (!typesAclReady || txnCreated) return;
    if (allowedTypes.length) {
      const allowed = new Set(allowedTypes.map((t) => t.id));
      const filtered = selectedTypeIds.filter((id) => allowed.has(id));
      if (filtered.length !== selectedTypeIds.length) {
        setSelectedTypeIds(filtered);
        setTypeId(filtered[0] || "");
      }
    }
    if (
      selectedTypeIds.length === 0 &&
      allowedTypes.length === 1 &&
      !typeId
    ) {
      const only = allowedTypes[0]!.id;
      setSelectedTypeIds([only]);
      setTypeId(only);
    }
  }, [
    typesAclReady,
    allowedTypes,
    typeId,
    selectedTypeIds,
    txnCreated,
  ]);

  async function findOpenSupply(): Promise<OpenSupplyTxnView | null> {
    if (!selectedTypeIds.length) return null;
    const res = await fetch(
      `/api/wizard/mostamari?action=open-supply&typeIds=${encodeURIComponent(selectedTypeIds.join(","))}`,
    );
    const data = await res.json();
    if (!res.ok || !data.ok) {
      throw new Error(data.message || "بررسی تراکنش باز ناموفق بود");
    }
    return data.open ? (data.open as OpenSupplyTxnView) : null;
  }

  async function createMostamariTxn() {
    const primary = selectedTypeIds[0];
    if (!primary || !selectedTypes.length) return;
    try {
      const blocked = await findOpenSupply();
      if (blocked) {
        setOpenSupplyTxn(blocked);
        setCreateConfirmOpen(false);
        return;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "بررسی تراکنش باز ناموفق بود");
      setCreateConfirmOpen(false);
      return;
    }
    const createTitle =
      title.trim() ||
      (selectedTypes.length === 1
        ? defaultMostamariTxnTitle(selectedTypes[0]!.shortFa, date)
        : defaultMostamariTxnTitle(
            `چند نوع (${selectedTypes.length})`,
            date,
          ));
    if (!createTitle) return;
    const data = await post({
      action: "create",
      title: createTitle,
      date,
      typeId: primary,
      typeIds: selectedTypeIds,
    });
    if (!data) return;
    setTitle(createTitle);
    setCreateConfirmOpen(false);
    const newId = Number(data.trId);
    setTrId(newId);
    try {
      sessionStorage.setItem(
        `paydisk-mst-types-${newId}`,
        JSON.stringify(selectedTypeIds),
      );
    } catch {
      /* ignore */
    }
    setStep("shebaPreprocess");
    const typesQ = selectedTypeIds.join(",");
    router.replace(
      `/request/new?family=mostamari&trId=${newId}&type=${primary}&types=${encodeURIComponent(typesQ)}&step=shebaPreprocess`,
    );
  }

  const loadMeta = useCallback(async () => {
    try {
      const res = await fetch("/api/wizard/mostamari");
      const data = await res.json();
      if (res.ok && data.ok) {
        setLabOk(!!data.labWrites);
        if (typeof data.calcDraft === "boolean") setCalcDraft(!!data.calcDraft);
        setDb(data.dbLabel || data.mode || "");
        applyAllowedTypes(data.types, data.access?.allowedMostamariIds);
        if (data.access) {
          setCanCreateAccess(!!data.access.canCreate);
          setCanApproveAccess(!!data.access.canApprove);
          setCanDownloadDisketteAccess(data.access.canDownloadDiskette !== false);
          setCanDownloadDraftAccess(!!data.access.canDownloadDraft);
          setIsAdmin(data.access.role === "admin");
        }
      }
    } catch {
      /* ignore */
    }
  }, [applyAllowedTypes]);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => r.json())
      .then((d) => {
        const role = d?.access?.role || d?.user?.role;
        setIsAdmin(!!d?.ok && (role === "admin" || !!d?.access?.canSeeSettings));
        if (d?.ok && d?.access) {
          applyAllowedTypes(undefined, d.access.allowedMostamariIds);
          setCanCreateAccess(!!d.access.canCreate);
          setCanApproveAccess(!!d.access.canApprove);
          setCanDownloadDisketteAccess(d.access.canDownloadDiskette !== false);
          setCanDownloadDraftAccess(!!d.access.canDownloadDraft);
        }
      })
      .catch(() => setIsAdmin(false));
  }, [applyAllowedTypes]);

  async function restoreShebaReview(id: number) {
    try {
      const [preRes, sayahRes] = await Promise.all([
        fetch("/api/sayah/mostamari-preprocess", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "load", trId: id }),
        }),
        fetch("/api/sayah/mostamari-review", {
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
      const res = await fetch(`/api/wizard/mostamari?trId=${id}`);
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(
          data.message ||
            "بارگذاری تراکنش مستمری ناموفق — هدف دیتابیس را بررسی کنید (lab/155/157)",
        );
        return;
      }
      applyAllowedTypes(data.types, data.access?.allowedMostamariIds);
      if (data.access) {
        setCanCreateAccess(!!data.access.canCreate);
        setCanApproveAccess(!!data.access.canApprove);
        setCanDownloadDisketteAccess(data.access.canDownloadDiskette !== false);
        setCanDownloadDraftAccess(!!data.access.canDownloadDraft);
        if (data.access.role === "admin") setIsAdmin(true);
      }
      const h = data.header;
      setTrId(Number(h.Id));
      setPreprocessSaved(false);
      setSayahChecked(false);
      setSayahGateOk(false);
      void restoreShebaReview(Number(h.Id));
      setListLoaded(false);
      setListActionActive(null);
      setListRows([]);
      setListTotal(0);
      setListTotalExact(false);
      setListTotalPages(1);
      setTitle(String(h.Title || ""));
      const regIso = toIsoDate(h.RegistrationDate);
      const relIso = toIsoDate(h.RelatedTo);
      // Period picker = RelatedTo (دوره پرداخت); fall back to registration.
      setDate(relIso || regIso || todayIso());
      setPayedRows(Number(h.payedRows || 0));
      setPaySource(
        h.paySource === "draft" || h.paySource === "live" || h.paySource === "none"
          ? h.paySource
          : Number(h.payedRows || 0) > 0
            ? "live"
            : "none",
      );
      setKy(h.Ky || null);
      setListToken(h.ListToken != null ? String(h.ListToken) : null);
      setBankToken(
        h.FileName != null
          ? String(h.FileName)
          : h.ExportToken != null
            ? String(h.ExportToken)
            : null,
      );
      setApproved(!!h.approved);
      setCompareResult(null);
      setCompareOpen(false);
      setCompareError(null);
      if (h.Year) {
        setYearMonth(String(h.Year).replace(/\D/g, "").slice(0, 6));
      } else {
        setYearMonth(defaultYearMonth(relIso || regIso));
      }
      const fromHeader = (h.typeId as MostamariTypeId) || "";
      const fromTitle =
        inferMostamariTypeFromTitle(
          `${h.Title || ""} ${h.Description || ""}`,
        ) || "";
      // Prefer server inference / title over a stale empty URL type.
      const resolvedType = (fromHeader || fromTitle || urlType || "") as
        | MostamariTypeId
        | "";
      setTypeId(resolvedType);
      const typesFromUrl = (searchParams.get("types") || "")
        .split(/[,،\s]+/)
        .map((s) => s.trim())
        .filter((s): s is MostamariTypeId => !!getMostamariType(s));
      let typesFromStore: MostamariTypeId[] = [];
      try {
        const raw = sessionStorage.getItem(`paydisk-mst-types-${id}`);
        if (raw) {
          const parsed = JSON.parse(raw) as unknown;
          if (Array.isArray(parsed)) {
            typesFromStore = parsed
              .map((x) => String(x))
              .filter((s): s is MostamariTypeId => !!getMostamariType(s));
          }
        }
      } catch {
        /* ignore */
      }
      const typesFromDesc = parseMostamariTypeIdsFromText(
        `${h.Title || ""} ${h.Description || ""}`,
      );
      const seed =
        typesFromUrl[0] ||
        typesFromDesc[0] ||
        typesFromStore[0] ||
        resolvedType ||
        "";
      const recovered = recoverMostamariMultiTypes({
        title: String(h.Title || ""),
        description: String(h.Description || ""),
        selected:
          typesFromUrl.length > 1
            ? typesFromUrl
            : typesFromDesc.length > 1
              ? typesFromDesc
              : typesFromStore.length > 1
                ? typesFromStore
                : seed && getMostamariType(seed)
                  ? [seed as MostamariTypeId]
                  : [],
      });
      // Prefer longest known multi-select (URL → marker → recover → session → single).
      const candidates = [
        typesFromUrl,
        typesFromDesc,
        recovered,
        typesFromStore,
      ].sort((a, b) => b.length - a.length);
      const best = candidates.find((c) => c.length > 0);
      if (best?.length) {
        setSelectedTypeIds(best);
        try {
          sessionStorage.setItem(
            `paydisk-mst-types-${id}`,
            JSON.stringify(best),
          );
        } catch {
          /* ignore */
        }
      } else if (resolvedType && getMostamariType(resolvedType)) {
        setSelectedTypeIds([resolvedType]);
      }
      setLabOk(!!data.labWrites);
      if (typeof data.calcDraft === "boolean") setCalcDraft(!!data.calcDraft);
      setDb(data.dbLabel || "");
      setMsg(
        fromHeader || fromTitle
          ? `تراکنش مستمری #${h.Id}`
          : `تراکنش مستمری #${h.Id} — نوع را دستی انتخاب کنید`,
      );
      // Open the transaction on the step it is actually on.
      setZihesabApproved(data.zihesabApproved !== false);
      const serverStep = normalizeMostamariStep(String(data.currentStep || ""));
      setStep(
        serverStep ||
          inferMostamariStep({
            payedRows: Number(h.payedRows || 0),
            approved: !!h.approved,
            cancelled: h.Ky === "CANCELLED",
          }),
      );
      txnOpened.current = true;
    } catch {
      setError("خطای شبکه در بارگذاری تراکنش");
    } finally {
      setLoadingTxn(false);
    }
  }, [urlType, applyAllowedTypes, searchParams]);

  useEffect(() => {
    void loadMeta();
  }, [loadMeta]);

  useEffect(() => {
    const onDb = () => {
      void loadMeta();
      if (urlTrId) void loadTxn(urlTrId);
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
  }, [loadMeta, loadTxn, urlTrId]);

  useEffect(() => {
    if (urlTrId) void loadTxn(urlTrId);
  }, [urlTrId, loadTxn]);

  useEffect(() => {
    if (!pipeline.some((s) => s.id === step)) {
      const mapped = normalizeMostamariStep(step);
      setStep(mapped && pipeline.some((s) => s.id === mapped) ? mapped : trId ? "type" : "family");
    }
  }, [pipeline, step, trId, payedRows, approved, ky]);

  useEffect(() => {
    if (loadingTxn || !txnOpened.current) return;
    if (trId && step !== "type") rememberWizardStep("mostamari", trId, step);
  }, [trId, step, loadingTxn]);

  /** Clear progress chrome when leaving calculate — avoids looking like a re-run. */
  useEffect(() => {
    if (step === "calculate" || calcRunning) return;
    setCalcPct(0);
    setCalcElapsed(0);
    setCalcRows(null);
  }, [step, calcRunning]);

  /** Step 3 (Sayah): keep «اجرای تطبیق سیاح» as the default primary action. */
  useEffect(() => {
    if (step !== "sayahMatch") return;
    setBankActionActive(null);
  }, [step]);

  useEffect(() => {
    if (step !== "zihesab" || !trId) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(`/api/wizard/moheb-return?family=mostamari&trId=${trId}`);
        const data = await res.json().catch(() => ({}));
        if (cancelled || !res.ok || !data.ok) return;
        const rows = Array.isArray(data.rows) ? data.rows : [];
        setZihesabRows(
          rows.filter((row: { decisionStatus?: string }) => row.decisionStatus !== "approved"),
        );
      } catch {
        if (!cancelled) setError("خواندن خلاصه ذی‌حساب ناموفق بود");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [step, trId]);

  /** After Moheb: draft pay list without saved Moheb mismatches. */
  useEffect(() => {
    if (step !== "finalApprove" || !trId) return;
    setListActionActive("load");
    void loadList(trId, 1, listPageSize, true);
    void (async () => {
      try {
        const res = await fetch(
          `/api/wizard/moheb-return?family=mostamari&trId=${trId}&summary=0`,
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          setMohebMismatchCount(0);
          return;
        }
        setMohebMismatchCount(Number(data.labeledCount || 0));
      } catch {
        setMohebMismatchCount(0);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load when entering the post-Moheb list
  }, [step, trId]);

  async function post(body: Record<string, unknown>, signal?: AbortSignal) {
    setBusy(true);
    setError(null);
    setMsg(null);
    try {
      const res = await fetch("/api/wizard/mostamari", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal,
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        if (data.code === "open-supply" && data.open) {
          setOpenSupplyTxn(data.open as OpenSupplyTxnView);
          setCreateConfirmOpen(false);
          return null;
        }
        setError(data.message || "عملیات ناموفق");
        return null;
      }
      setMsg(data.message || "انجام شد");
      return data;
    } catch (err) {
      if (signal?.aborted) {
        setError("محاسبه متوقف شد");
        return null;
      }
      setError(err instanceof Error ? err.message : "خطای شبکه");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function stopCalculate() {
    calcAbort.current?.abort();
    if (!trId) return;
    try {
      await fetch("/api/wizard/mostamari", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cancel-calc", trId }),
      });
    } catch {
      /* SQL cancel is requested separately from the aborted fetch */
    }
    setCalcRunning(false);
    setError("محاسبه متوقف شد");
  }

  async function cancelDeleteTxn() {
    if (!trId || !labOk || cancelBusy) return;
    const warn = approvedLocked
      ? `تراکنش #${trId} تایید / علامت‌خورده است.\n\nلغو ایمن:\n۱) پاک شدن پیش‌نویس و محاسبه\n۲) حذف ردیف‌های جدول اصلی و پیش‌نویس\n۳) حذف برگشتی محب، سیاح، پارتیشن و تایید ذی‌حساب\n۴) حذف هدر تراکنش\n\nبرگشت‌پذیر نیست.`
      : `لغو و حذف پیش‌نویس #${trId}؟\n\n۱) پاک شدن محاسبه پیش‌نویس\n۲) حذف ردیف‌های پیش‌نویس و جدول اصلی\n۳) حذف برگشتی محب، سیاح، پارتیشن و تایید ذی‌حساب\n۴) حذف هدر تراکنش\n\nبرگشت‌پذیر نیست.`;
    if (!window.confirm(warn)) return;
    if (
      !window.confirm(`تایید نهایی: تراکنش #${trId} برای همیشه حذف شود؟`)
    ) {
      return;
    }
    setCancelBusy(true);
    try {
      const data = await post({
        action: "cancel-delete",
        trId,
        deleteHeader: true,
      });
      if (!data) return;
      setMsg(data.message || `تراکنش #${trId} حذف شد`);
      router.replace("/request/new?family=mostamari");
    } finally {
      setCancelBusy(false);
    }
  }

  const cancelTxnBtn =
    trId && labOk ? (
      <button
        type="button"
        className="btn btn-danger"
        disabled={busy || cancelBusy || approveRunning || calcRunning}
        title="لغو ایمن — حذف محاسبه و هدر"
        onClick={() => void cancelDeleteTxn()}
      >
        {cancelBusy ? <LoadingSpinner size="sm" inline /> : null}
        لغو و حذف تراکنش
      </button>
    ) : null;

  async function refreshReview(id: number, aliveOnly = familyAliveOnly) {
    // Default: fast GROUP BY Money (no Person join). alive=1 = ops IsDead=0 (slower).
    const aliveQ = aliveOnly ? "&alive=1" : "";
    const res = await fetch(
      `/api/wizard/mostamari?action=review&trId=${id}&page=1&pageSize=10${aliveQ}`,
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      setError((data as { message?: string }).message || "گزارش مبلغ ناموفق");
      return false;
    }
    setPayedRows(Number(data.total || 0));
    setMoneyHist(Array.isArray(data.moneyHistogram) ? data.moneyHistogram : []);
    setAliveHist(Array.isArray(data.aliveHistogram) ? data.aliveHistogram : []);
    setFamilyMoneyReport(
      Array.isArray(data.familyMoneyReport) ? data.familyMoneyReport : [],
    );
    setFamilyAliveTotal(Number(data.familyAliveTotal || 0));
    setFamilyMoneyGrandTotal(Number(data.familyMoneyGrandTotal || 0));
    setDeadCount(Number(data.deadCount || 0));
    setDeadMoneySum(Number(data.deadMoneySum || 0));
    setFamilyAliveOnly(!!data.familyReportAliveOnly);
    const pr = data.personReport;
    setPersonReport(
      pr && typeof pr === "object" && pr.ok === true
        ? (pr as MostamariPersonReportResult)
        : null,
    );
    const ms = data.multiSupplyReport;
    setMultiSupplyReport(
      ms && typeof ms === "object" && ms.ok === true
        ? (ms as MostamariMultiSupplyReport)
        : null,
    );
    if (data.header?.Ky) setKy(data.header.Ky);
    if (data.header?.approved != null) setApproved(!!data.header.approved);
    setMsg(data.message || null);
    return true;
  }

  async function loadIbnDup() {
    const res = await fetch("/api/wizard/mostamari?action=ibn-dup&limit=50");
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      setError((data as { message?: string }).message || "بررسی شبا ناموفق");
      setIbnChecked(false);
      return false;
    }
    setIbnRows(Array.isArray(data.rows) ? data.rows : []);
    setIbnChecked(true);
    setIbnPage(1);
    setMsg(data.message || null);
    return true;
  }

  function applyExactListTotal(total: number, pageSize: number) {
    const ps = Math.max(1, pageSize);
    setListTotal(total);
    setListTotalExact(true);
    setListTotalPages(Math.max(1, Math.ceil(Math.max(total, 1) / ps) || 1));
  }

  async function refreshListCount(
    id: number,
    pageSize = listPageSize,
    excludeMoheb = false,
  ) {
    const seq = ++listCountSeq.current;
    setListCountBusy(true);
    try {
      const res = await fetch(
        `/api/wizard/mostamari?action=list-count&trId=${id}${excludeMoheb ? "&excludeMoheb=1" : ""}`,
      );
      const data = await res.json();
      if (seq !== listCountSeq.current) return;
      if (res.ok && data.ok) {
        applyExactListTotal(Number(data.total || 0), pageSize);
      }
    } catch {
      /* keep the last exact total; do not grow pages from the current page */
    } finally {
      if (seq === listCountSeq.current) setListCountBusy(false);
    }
  }

  async function loadList(
    id: number,
    page = 1,
    pageSize = listPageSize,
    excludeMoheb = false,
  ) {
    setListLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/wizard/mostamari?action=list&trId=${id}&page=${page}&pageSize=${pageSize}${excludeMoheb ? "&excludeMoheb=1" : ""}`,
      );
      const data = await res.json();
      if (res.ok && data.ok) {
        const ps = Number(data.pageSize || pageSize);
        const pg = Number(data.page || 1);
        setListRows(Array.isArray(data.rows) ? data.rows : []);
        setListPage(pg);
        setListPageSize(ps);
        setListLoaded(true);
        if (data.totalExact) {
          listCountSeq.current += 1;
          setListCountBusy(false);
          applyExactListTotal(Number(data.total || 0), ps);
        } else {
          void refreshListCount(id, ps, excludeMoheb);
        }
        setMsg(data.message || null);
      } else {
        setListLoaded(false);
        setError(data.message || "بارگذاری لیست ناموفق");
      }
    } catch {
      setListLoaded(false);
      setError("خطای شبکه در بارگذاری لیست");
    } finally {
      setListLoading(false);
    }
  }

  async function runPairDiff() {
    if (!trId) return;
    const peer = Number(peerTrId);
    if (!peer) {
      setError("شماره تراکنش جفت (مستمری ↔ افزایش) را وارد کنید");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/wizard/mostamari?action=pair-diff&trId=${trId}&peerTrId=${peer}&limit=30`,
      );
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.message || "مقایسه ناموفق");
        return;
      }
      setPairOnlyA(Array.isArray(data.onlyInTrId) ? data.onlyInTrId : []);
      setPairOnlyB(Array.isArray(data.onlyInPeer) ? data.onlyInPeer : []);
      setPairMoney(Array.isArray(data.moneyMismatch) ? data.moneyMismatch : []);
      setMsg(data.message || null);
    } finally {
      setBusy(false);
    }
  }

  async function runMissingIbn() {
    if (!trId) {
      setError("ابتدا تراکنش را ثبت کنید");
      return;
    }
    setBusy(true);
    setError(null);
    setMissingIbnQueried(true);
    try {
      const typeQ = typeId ? `&typeId=${encodeURIComponent(typeId)}` : "";
      const res = await fetch(
        `/api/wizard/mostamari?action=missing-ibn&trId=${trId}&limit=100${typeQ}`,
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setMissingIbn([]);
        setError(
          (data && data.message) ||
            `استعلام فاقد شبا ناموفق (${res.status})`,
        );
        return;
      }
      setMissingIbn(Array.isArray(data.rows) ? data.rows : []);
      setMsg(data.message || null);
    } catch {
      setMissingIbn([]);
      setError("خطای شبکه در استعلام فاقد شبا");
    } finally {
      setBusy(false);
    }
  }

  const listColumns = useMemo(() => {
    const hideRawEn = new Set(["ReceiverNID", "CID", "SupplyLocationId"]);
    if (listRows.length) {
      const keys = Object.keys(listRows[0]!).filter((k) => !hideRawEn.has(k));
      const ordered = MOSTAMARI_OPS_LIST_COLS.filter((c) => keys.includes(c));
      const extra = keys.filter(
        (k) => !(MOSTAMARI_OPS_LIST_COLS as readonly string[]).includes(k),
      );
      return [...ordered, ...extra];
    }
    return [...MOSTAMARI_OPS_LIST_COLS];
  }, [listRows]);

  if (loadingTxn && !trId) {
    return <LoadingBlock label="بارگذاری تراکنش مستمری…" />;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="font-[family-name:var(--font-display)] text-2xl">
            ویزارد مستمری
          </h1>
          <p className="text-xs text-[var(--ink-soft)] mt-1">
            {trId ? `تراکنش #${trId}` : "تراکنش جدید"}
            {selectedType ? ` · ${selectedType.shortFa}` : ""}
          </p>
        </div>
        <Link href="/?family=mostamari" className="btn btn-ghost text-xs">
          بازگشت به فهرست
        </Link>
      </div>

      <nav className="stepper" aria-label="مراحل مستمری">
        {pipeline.map((s, i) => {
          const active = s.id === step;
          /** Real progress — not only “index before current”. */
          const progressDone = (() => {
            switch (s.id) {
              case "family":
              case "type":
              case "define":
                return txnCreated;
              case "shebaPreprocess":
                return preprocessSaved || alreadyCalculated || approved || i < idx;
              case "sayahMatch":
                return (
                  !!skipped.sayahMatch ||
                  sayahChecked ||
                  sayahGateOk ||
                  alreadyCalculated ||
                  approved
                );
              case "calculate":
                return alreadyCalculated || approved || payedRows > 0;
              case "report":
                return (
                  !!skipped.report ||
                  alreadyCalculated ||
                  approved ||
                  i < idx
                );
              case "ibn":
                return !!skipped.ibn || alreadyCalculated || approved || i < idx;
              case "payList":
                return (
                  listLoaded ||
                  listTotal > 0 ||
                  approved ||
                  !!skipped.payList ||
                  i < idx
                );
              case "pairSync":
                return !!skipped.pairSync || i < idx;
              case "bankPrep":
                return !!skipped.bankPrep || !!bankToken || i < idx;
              case "moheb":
                return !!skipped.moheb || approved || i < idx;
              case "finalApprove":
                return approved || ky === "CANCELLED" || i < idx;
              case "approve":
              case "letterSend":
                return (approved && zihesabApproved) || ky === "CANCELLED";
              case "zihesab":
                return zihesabApproved && approved;
              case "readyPay":
              case "postPay":
                return !!skipped.postPay || !!skipped.readyPay;
              default:
                return false;
            }
          })();
          const done = progressDone || i < idx || !!skipped[s.id];
          // Created txn: type is locked — don't reopen step 1 for editing.
          const typeLocked = txnCreated && s.id === "type";
          // After approve: still allow visiting steps; only recalculate is blocked in-step.
          const stepNavBlocked = typeLocked || navLocked;
          const showDone = done || typeLocked || (approvedLocked && s.id === "calculate");
          return (
            <button
              key={s.id}
              type="button"
              className={`stepper-item ${active ? "is-active" : ""} ${showDone ? "is-done" : ""}`}
              title={
                typeLocked
                  ? "نوع تراکنش پس از ثبت قابل تغییر نیست"
                  : approvedLocked && s.id === "calculate"
                    ? "پس از تایید می‌توانید ببینید؛ محاسبه مجدد ممکن نیست"
                    : navLocked
                      ? "تا پایان عملیات جاری نمی‌توانید مرحله را عوض کنید"
                      : s.label
              }
              disabled={stepNavBlocked}
              onClick={() => {
                if (stepNavBlocked) return;
                if (i <= idx || trId || done || approved) setStep(s.id);
              }}
            >
              <div className="stepper-dot">{showDone ? "✓" : i + 1}</div>
              <div className="stepper-label">
                {s.label}
                {s.optional ? (
                  <span className="text-[10px] opacity-70"> · اختیاری</span>
                ) : null}
              </div>
            </button>
          );
        })}
      </nav>

      {!labOk ? (
        <div className="rounded-xl bg-[#fff1db] text-[#a15c00] px-4 py-3 text-sm">
          در حال حاضر امکان نوشتن یا محاسبه روی پایگاه داده فعال نیست. از تنظیمات، هدف
          مجاز را انتخاب کنید.
        </div>
      ) : null}
      {error ? (
        <div className="rounded-xl bg-[#fde6e9] text-[var(--bad)] px-4 py-3 text-sm">
          {error}
        </div>
      ) : null}
      {msg ? <div className="text-xs text-[var(--brand)]">{msg}</div> : null}

      {step === "family" ? (
        <div className="panel p-5 space-y-4">
          <h2 className="font-[family-name:var(--font-display)] text-2xl">نوع دیسکت را انتخاب کنید</h2>
          {txnCreated ? (
            <>
              <div className="rounded-xl border border-[var(--line)] p-3 text-sm font-semibold">
                مستمری
              </div>
              <button type="button" className="btn btn-ghost" onClick={() => setStep("type")}>
                ادامه
              </button>
            </>
          ) : (
            <div className="grid sm:grid-cols-2 gap-3">
              <button
                type="button"
                className="type-card text-right"
                onClick={() => router.push("/request/new")}
              >
                <div className="font-semibold">یارانه مراکز</div>
              </button>
              <button
                type="button"
                className="type-card text-right is-selected"
                onClick={() => setStep("type")}
              >
                <div className="font-semibold">مستمری</div>
              </button>
            </div>
          )}
        </div>
      ) : null}

      {step === "type" ? (
        <div className="panel p-5 space-y-4">
          <h2 className="font-[family-name:var(--font-display)] text-2xl">نوع مستمری</h2>
          <div className="max-w-xl">
            {txnCreated ? (
              <UiSelect
                id="mst-type-select"
                label="انتخاب نوع"
                searchable={false}
                placeholder="نوع تراکنش"
                value={typeId || ""}
                disabled
                options={allowedTypes.map((t) => ({
                  value: t.id,
                  label: mostamariTypeSelectLabel(t),
                  title: `${t.titleFa}${t.ky ? ` · Ky=${t.ky}` : ""}`,
                }))}
                onChange={() => {}}
              />
            ) : (
              <UiSelect
                id="mst-type-select"
                label="انتخاب نوع / محل تأمین"
                multiple
                searchable
                searchPlaceholder="جستجو با کد محل تأمین یا نام… مثلاً 54 یا اتیسم"
                placeholder="یک یا چند نوع را انتخاب کنید…"
                value={selectedTypeIds}
                options={allowedTypes.map((t) => ({
                  value: t.id,
                  label: mostamariTypeSelectLabel(t),
                  title: `${t.titleFa}${t.ky ? ` · Ky=${t.ky}` : ""}`,
                }))}
                onChange={(vals) => {
                  const next = vals
                    .map((v) => v as MostamariTypeId)
                    .filter((id) => !!getMostamariType(id));
                  setSelectedTypeIds(next);
                  setTypeId(next[0] || "");
                  setSkipped({});
                }}
              />
            )}
          </div>
          {!txnCreated && selectedTypes.length > 0 ? (
            <div className="rounded-xl border border-[var(--line)] bg-[var(--paper-2)] px-3 py-3 space-y-2">
              <div className="text-sm font-semibold">
                توضیحات انواع انتخاب‌شده
              </div>
              <ul className="space-y-2">
                {selectedTypes.map((t) => (
                  <li key={t.id} className="text-sm leading-7">
                    <span className="font-medium">
                      {mostamariTypeSelectLabel(t)}
                    </span>
                    <span className="text-[var(--ink-soft)]">
                      {" — "}
                      {t.titleFa}
                      {t.ky ? ` · Ky=${t.ky}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : selectedType ? (
            <p className="text-sm text-[var(--ink-soft)]">
              {mostamariTypeSelectLabel(selectedType)}
              {selectedType.ky ? (
                <span className="text-[var(--ink-soft)]"> · Ky={selectedType.ky}</span>
              ) : null}
            </p>
          ) : null}
          {!txnCreated && typesAclReady && !allowedTypes.length ? (
            <p className="text-sm text-[var(--bad)]">
              هیچ نوع مستمری برای حساب شما مجاز نیست — از ادمین در تنظیمات دسترسی بخواهید.
            </p>
          ) : null}
          {!txnCreated &&
          typesAclReady &&
          allowedTypes.length > 0 &&
          allowedTypes.length < MOSTAMARI_TYPES.length ? (
            <p className="text-xs text-[var(--ink-soft)]">
              فقط {allowedTypes.length} نوع از {MOSTAMARI_TYPES.length} نوع کاتالوگ برای شما
              مجاز است. انواع جدید (ماده ۲۷، لوازم بهداشتی، اتیسم، نگهداری، …) را ادمین باید در
              تنظیمات دسترسی اضافه کند.
            </p>
          ) : null}
          {txnCreated ? (
            <p className="text-xs text-[var(--ink-soft)]">
              تراکنش #{trId} قبلاً ثبت شده — نوع قابل تغییر نیست. برای کار روی این تراکنش از
              مراحل بعدی استفاده کنید.
            </p>
          ) : null}
          {txnCreated ? (
          <NavButtons
            onPrev={undefined}
            busy={navLocked}
            nextDisabled={
              selectedTypeIds.length === 0 ||
              (!txnCreated &&
                (!canCreateAccess ||
                  (allowedTypes.length > 0 &&
                    selectedTypeIds.some(
                      (id) => !allowedTypes.some((t) => t.id === id),
                    ))))
            }
            nextLabel={txnCreated ? "ادامه" : undefined}
            onNext={() => {
              if (navLocked) return;
              if (txnCreated) {
                setStep(payedRows > 0 ? "calculate" : "shebaPreprocess");
                return;
              }
              if (
                allowedTypes.length &&
                selectedTypeIds.some(
                  (id) => !allowedTypes.some((t) => t.id === id),
                )
              ) {
                setError("یکی از انواع انتخاب‌شده برای حساب شما مجاز نیست");
                return;
              }
              if (selectedTypes.length === 1 && selectedType) {
                const nextTitle = defaultMostamariTxnTitle(
                  selectedType.shortFa,
                  date,
                );
                if (
                  !title.trim() ||
                  title.trim() === selectedType.shortFa ||
                  title.trim() === "مستمری سازمان"
                ) {
                  setTitle(nextTitle);
                }
              } else if (selectedTypes.length > 1) {
                const nextTitle = defaultMostamariTxnTitle(
                  `چند نوع (${selectedTypes.length})`,
                  date,
                );
                if (
                  !title.trim() ||
                  title.trim() === "مستمری سازمان" ||
                  selectedTypes.some((t) => title.trim() === t.shortFa)
                ) {
                  setTitle(nextTitle);
                }
              }
              setStep("shebaPreprocess");
            }}
          >
            {cancelTxnBtn}
          </NavButtons>
          ) : null}
        </div>
      ) : null}

      {step === "type" && !txnCreated ? (
        <div className="panel p-5 space-y-4">
          <h2 className="font-[family-name:var(--font-display)] text-2xl">تعریف تراکنش</h2>
          <div className="grid sm:grid-cols-2 gap-3 max-w-3xl">
            <div className="field">
              <label htmlFor="mst-title">عنوان</label>
              <input
                id="mst-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="مثلاً مستمری 5 آبان 1405"
                disabled={defineFieldsLocked}
                readOnly={defineFieldsLocked}
              />
            </div>
            <PersianDatePicker
              id="mst-date"
              label="تاریخ دوره پرداخت"
              value={date}
              onChange={(next) => {
                setDate(next);
                if (defineFieldsLocked || !selectedType) return;
                const prevAuto = defaultMostamariTxnTitle(
                  selectedType.shortFa,
                  date,
                );
                const nextAuto = defaultMostamariTxnTitle(
                  selectedType.shortFa,
                  next,
                );
                // Keep title in sync with period when user hasn't customized it.
                if (
                  !title.trim() ||
                  title.trim() === selectedType.shortFa ||
                  title.trim() === "مستمری سازمان" ||
                  title.trim() === prevAuto
                ) {
                  setTitle(nextAuto);
                }
              }}
              disabled={defineFieldsLocked}
            />
          </div>
          {defineFieldsLocked ? (
            <p className="text-xs text-[var(--ink-soft)] leading-5">
              برای تراکنش ثبت‌شده یا محاسبه‌شده، عنوان و تاریخ دوره قابل ویرایش نیستند.
            </p>
          ) : null}
          <NavButtons
            onPrev={undefined}
            nextLabel={trId ? "ادامه" : "ثبت تراکنش"}
            nextDisabled={
              busy ||
              (!trId &&
                (!title.trim() || !labOk || selectedTypeIds.length === 0))
            }
            busy={navLocked}
            actionBusy={busy && !trId}
            onNext={async () => {
              if (trId) {
                goNext();
                return;
              }
              if (!selectedTypeIds.length) return;
              setBusy(true);
              try {
                const blocked = await findOpenSupply();
                if (blocked) {
                  setOpenSupplyTxn(blocked);
                  return;
                }
              } catch (err) {
                setError(err instanceof Error ? err.message : "بررسی تراکنش باز ناموفق بود");
                return;
              } finally {
                setBusy(false);
              }
              setCreateConfirmOpen(true);
            }}
          >
            {cancelTxnBtn}
          </NavButtons>
        </div>
      ) : null}

      {step === "shebaPreprocess" && trId ? (
        <YaraneShebaReviewPanel
          mode="preprocess"
          family="mostamari"
          trId={trId}
          isAdmin={isAdmin}
          busy={navLocked}
          onBusy={setPanelBusy}
          onError={setError}
          gateOk={sayahGateOk}
          onGateChange={setSayahGateOk}
          onCheckedChange={setSayahChecked}
          onPreprocessSaved={setPreprocessSaved}
          onPrev={goPrev}
          onNext={() => {
            if (!preprocessSaved) {
              setError("ابتدا پیش‌پردازش را ذخیره کنید");
              return;
            }
            setStep("sayahMatch");
          }}
          hint={
            <>
              قبل از سیاح، کد ملی و شبای همه اشخاص حقیقی این تراکنش پیش‌پردازش
              می‌شود و فقط ایراد ورود داده در جدول ShebaPreprocess ذخیره می‌شود.
            </>
          }
        />
      ) : null}

      {step === "sayahMatch" ? (
        <div className="space-y-4">
          {approvedLocked ? (
            <p className="text-sm text-[#8a6d1d] bg-[#fff8e6] rounded-xl px-4 py-3">
              این تراکنش تایید شده است — می‌توانید نتایج سیاح را ببینید؛ محاسبه مجدد در
              مرحله بعد قفل است.
            </p>
          ) : null}
          {trId ? (
          <YaraneShebaReviewPanel
            mode="sayah"
            family="mostamari"
            trId={trId}
            isAdmin={isAdmin}
            busy={navLocked}
            onBusy={setPanelBusy}
            onError={setError}
            gateOk={sayahGateOk || !!skipped.sayahMatch || approvedLocked}
            preprocessSaved={preprocessSaved || payedRows > 0 || approvedLocked}
            onGateChange={setSayahGateOk}
            onCheckedChange={setSayahChecked}
            hint={
              payedRows > 0
                ? "همه ردیف‌های پرداخت این تراکنش با کد ملی صاحب حساب و شبا بررسی می‌شوند. اگر تطبیق ندهد، شبای دیگر و کد ملی مددجو هم آزموده می‌شود."
                : "همه اشخاص حقیقی واجد شرایط این تراکنش، نه نمونه، با کد ملی و شبا بررسی می‌شوند."
            }
            onPrev={() => setStep("shebaPreprocess")}
            nextDisabled={!sayahChecked && !skipped.sayahMatch && !approvedLocked}
            onNext={() => {
              if (!sayahGateOk && isAdmin && !approvedLocked) {
                setSkipped((s) => ({ ...s, sayahMatch: true }));
              }
              goNext();
            }}
            beside={
              cancelTxnBtn ? (
                <span className="ms-auto inline-flex">{cancelTxnBtn}</span>
              ) : null
            }
          />
          ) : (
            <p className="text-sm">ابتدا تراکنش را ثبت کنید.</p>
          )}
          {false && missingIbnQueried ? (
            <div className="panel p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">فاقد شبا</h3>
                {missingIbn.length ? (
                  <button
                    type="button"
                    className="btn btn-ghost text-xs"
                    title="دانلود اکسل مغایرت فاقد شبا"
                    onClick={() => {
                      const stamp = new Date()
                        .toISOString()
                        .slice(0, 10)
                        .replace(/-/g, "");
                      downloadRowsAsXlsx({
                        filename: `missing-ibn-${trId}-${stamp}`,
                        sheetName: "فاقد شبا",
                        columns: [
                          "MismatchReason",
                          "NIDMadadjo",
                          "ReceiverNID",
                          "nidSame",
                          "FirstName",
                          "LastName",
                          "AccountNumber",
                          "Money",
                          "CenterTitle",
                          "ProvinceTitle",
                          "PersonId",
                        ],
                        columnTitles: {
                          MismatchReason: "علت مغایرت",
                          NIDMadadjo: "کد ملی مددجو",
                          ReceiverNID: "کد ملی صاحب حساب",
                          nidSame: "یکسان؟",
                          FirstName: "نام",
                          LastName: "نام خانوادگی",
                          AccountNumber: "شماره حساب",
                          Money: "مبلغ",
                          CenterTitle: "مرکز",
                          ProvinceTitle: "استان",
                          PersonId: "شناسه شخص",
                        },
                        rows: missingIbn.map((r) => {
                          const cid = String(r.NIDMadadjo ?? "").trim();
                          const recv = String(r.ReceiverNID ?? "").trim();
                          return {
                            ...r,
                            nidSame:
                              cid && recv
                                ? cid === recv
                                  ? "بله"
                                  : "خیر"
                                : "—",
                          };
                        }),
                      });
                    }}
                  >
                    دانلود مغایرت
                  </button>
                ) : null}
              </div>
              {!missingIbn.length ? (
                <p className="text-sm text-[var(--ink-soft)]">
                  {busy && bankActionActive === "missing-ibn"
                    ? "در حال استعلام…"
                    : "ردیفی یافت نشد — یا همه شبا دارند، یا نمونه خالی است."}
                </p>
              ) : null}
              {missingIbn.length ? (
              <FaDataTable
                columns={[
                  "MismatchReason",
                  "NIDMadadjo",
                  "ReceiverNID",
                  "nidSame",
                  "FirstName",
                  "LastName",
                  "AccountNumber",
                  "Money",
                  "CenterTitle",
                  "ProvinceTitle",
                  "PersonId",
                ]}
                columnTitles={{
                  MismatchReason: "علت مغایرت",
                  NIDMadadjo: "کد ملی مددجو",
                  ReceiverNID: "کد ملی صاحب حساب",
                  nidSame: "یکسان؟",
                  FirstName: "نام",
                  LastName: "نام خانوادگی",
                  AccountNumber: "شماره حساب",
                  Money: "مبلغ",
                  CenterTitle: "مرکز",
                  ProvinceTitle: "استان",
                  PersonId: "شناسه شخص",
                }}
                rows={missingIbn
                  .slice((missingPage - 1) * 10, missingPage * 10)
                  .map((r) => {
                    const cid = String(r.NIDMadadjo ?? "").trim();
                    const recv = String(r.ReceiverNID ?? "").trim();
                    return {
                      ...r,
                      nidSame:
                        cid && recv ? (cid === recv ? "بله" : "خیر") : "—",
                    };
                  })}
                empty="—"
                page={missingPage}
                totalPages={Math.max(1, Math.ceil(missingIbn.length / 10))}
                total={missingIbn.length}
                onPageChange={setMissingPage}
              />
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {step === "calculate" ? (
        <div className="panel p-5 space-y-4">
          <h2 className="font-[family-name:var(--font-display)] text-2xl">محاسبه</h2>
          {!typeId ? (
            <div className="space-y-2">
              <p className="text-sm text-[var(--bad)]">
                نوع تراکنش مشخص نیست — یک نوع انتخاب کنید.
              </p>
              <div className="flex flex-wrap gap-2">
                {allowedTypes.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => setTypeId(t.id)}
                  >
                    {mostamariTypeSelectLabel(t)}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-sm text-[var(--ink-soft)] leading-7">
              محاسبهٔ «{selectedType?.shortFa}» برای تراکنش #{trId}. تا پایان اجرا صفحه را
              نبندید.
            </p>
          )}
          <div className="text-sm">
            وضعیت محاسبه:{" "}
            <strong>
              {calcRunning
                ? "در حال اجرا…"
                : payedRows > 0
                  ? "انجام شده — می‌توانید به گزارش بروید"
                  : "هنوز محاسبه نشده"}
            </strong>
          </div>
          {approvedLocked ? (
            <div className="rounded-xl bg-[#fff8e6] text-[#8a6d1d] px-4 py-3 text-sm">
              این تراکنش تایید شده است — محاسبه مجدد ممکن نیست. برای ادامه به مراحل بعد
              بروید.
            </div>
          ) : payedRows > 0 && !calcRunning ? (
            <div className="rounded-xl bg-[#e8f4ee] text-[#1f7a4d] px-4 py-3 text-sm">
              این تراکنش قبلاً محاسبه شده است. ادامه دهید یا در صورت نیاز «محاسبه مجدد» را
              بزنید.
            </div>
          ) : null}
          {calcRunning ? (
            <div className="space-y-2 rounded-xl border border-[var(--line)] bg-[var(--paper)] px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>
                  پیشرفت تقریبی:{" "}
                  <strong dir="ltr">
                    {Math.round(calcPct).toLocaleString("fa-IR")}٪
                  </strong>
                </span>
                <span className="text-[var(--ink-soft)]" dir="ltr">
                  {Math.floor(calcElapsed / 60)}:
                  {String(calcElapsed % 60).padStart(2, "0")}
                  {calcRows != null
                    ? ` · ${calcRows.toLocaleString("fa-IR")} ردیف`
                    : ""}
                </span>
              </div>
              <div
                className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--line)]"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(calcPct)}
              >
                <div
                  className="h-full rounded-full bg-[var(--brand)] transition-[width] duration-500 ease-out"
                  style={{ width: `${Math.min(100, Math.max(0, calcPct))}%` }}
                />
              </div>
            </div>
          ) : null}
          {!sayahChecked && !skipped.sayahMatch && payedRows <= 0 ? (
            <div className="rounded-xl bg-[#fff8e6] text-[#8a6d1d] px-4 py-3 text-sm">
              ابتدا مرحلهٔ «تطبیق شبا» را ذخیره کنید (یا از آن مرحله برگردید).
            </div>
          ) : null}
          <NavButtons
            onPrev={goPrev}
            actionLabel={
              approvedLocked
                ? "محاسبه قفل است"
                : alreadyCalculated
                  ? "محاسبه مجدد"
                  : "محاسبه"
            }
            actionPrimary
            actionDisabled={
              !trId ||
              selectedTypeIds.length === 0 ||
              !labOk ||
              calcRunning ||
              approvedLocked ||
              (!sayahChecked &&
                !skipped.sayahMatch &&
                !alreadyCalculated &&
                payedRows <= 0)
            }
            busy={navLocked}
            actionBusy={calcRunning || busy}
            onAction={async () => {
              if (!trId) return;
              // Prefer stored multi-select (create) if step state lost a type.
              let calcTypeIds = selectedTypeIds;
              try {
                const raw = sessionStorage.getItem(
                  `paydisk-mst-types-${trId}`,
                );
                if (raw) {
                  const parsed = JSON.parse(raw) as unknown;
                  if (Array.isArray(parsed)) {
                    const stored = parsed
                      .map((x) => String(x))
                      .filter((s): s is MostamariTypeId =>
                        !!getMostamariType(s),
                      );
                    if (stored.length > calcTypeIds.length) {
                      calcTypeIds = stored;
                    }
                  }
                }
              } catch {
                /* ignore */
              }
              calcTypeIds = recoverMostamariMultiTypes({
                title,
                description: null,
                selected: calcTypeIds,
              });
              if (calcTypeIds.length > selectedTypeIds.length) {
                setSelectedTypeIds(calcTypeIds);
                try {
                  sessionStorage.setItem(
                    `paydisk-mst-types-${trId}`,
                    JSON.stringify(calcTypeIds),
                  );
                } catch {
                  /* ignore */
                }
              }
              if (!calcTypeIds.length) return;
              if (approvedLocked) {
                setError("پس از تایید نمی‌توان محاسبه را دوباره اجرا کرد.");
                return;
              }
              if (alreadyCalculated) {
                const ok = window.confirm(
                  "محاسبه قبلاً انجام شده. محاسبه مجدد ردیف‌ها را دوباره می‌سازد. ادامه؟",
                );
                if (!ok) return;
              }
              const expectedRows = calcTypeIds.some(
                (id) => id === "mst-base" || id === "mst-hadafmandi",
              )
                ? 1_600_000
                : calcTypeIds.includes("mst-emdad")
                  ? 80_000
                  : 50_000;
              const expectedSec = calcTypeIds.some(
                (id) => id === "mst-base" || id === "mst-hadafmandi",
              )
                ? 90
                : 60;
              calcAbort.current?.abort();
              const ac = new AbortController();
              calcAbort.current = ac;
              setCalcRunning(true);
              setCalcPct(1);
              setCalcElapsed(0);
              setCalcRows(null);
              setError(null);
              setMsg(null);
              const started = Date.now();
              const tick = window.setInterval(() => {
                const elapsed = Math.floor((Date.now() - started) / 1000);
                setCalcElapsed(elapsed);
                setCalcPct((prev) => {
                  const timePct =
                    95 * (1 - Math.exp(-elapsed / Math.max(30, expectedSec)));
                  return Math.max(prev, Math.min(95, timePct));
                });
              }, 1000);
              const poll = window.setInterval(() => {
                void (async () => {
                  try {
                    const res = await fetch(
                      `/api/wizard/mostamari?action=calc-progress&trId=${trId}`,
                    );
                    const data = await res.json().catch(() => ({}));
                    if (!res.ok || !data.ok || data.rows == null) return;
                    const rows = Number(data.rows);
                    if (!Number.isFinite(rows)) return;
                    setCalcRows(rows);
                    const rowPct = Math.min(
                      95,
                      (rows / Math.max(1, expectedRows)) * 100,
                    );
                    setCalcPct((prev) => Math.max(prev, rowPct));
                  } catch {
                    /* ignore probe errors while SP holds locks */
                  }
                })();
              }, 4000);
              try {
                const data = await post(
                  {
                    action: "calculate",
                    trId,
                    typeId: calcTypeIds[0],
                    typeIds: calcTypeIds,
                  },
                  ac.signal,
                );
                if (!data) return;
                setPayedRows(Number(data.payedRows || 0) > 0 ? 1 : 0);
                if (
                  data.paySource === "draft" ||
                  data.paySource === "live" ||
                  data.paySource === "none"
                ) {
                  setPaySource(data.paySource);
                } else if (Number(data.payedRows || 0) > 0) {
                  setPaySource(data.draft ? "draft" : "live");
                }
                setCalcPct(100);
                if (data.ms != null) {
                  setCalcElapsed(Math.round(Number(data.ms) / 1000));
                }
                setMsg(
                  data.message ||
                    "محاسبه تمام شد — برای گزارش، «ادامه» را بزنید سپس پیش‌نمایش.",
                );
              } finally {
                window.clearInterval(tick);
                window.clearInterval(poll);
                if (calcAbort.current === ac) calcAbort.current = null;
                setCalcRunning(false);
              }
            }}
            nextLabel="ادامه"
            nextDisabled={payedRows <= 0 || calcRunning}
            onNext={goNext}
          >
            {calcRunning ? (
              <button type="button" className="btn btn-ghost" onClick={() => void stopCalculate()}>
                توقف
              </button>
            ) : null}
            {cancelTxnBtn}
          </NavButtons>
        </div>
      ) : null}

      {step === "report" ? (
        <div className="panel p-5 space-y-4">
          <h2 className="font-[family-name:var(--font-display)] text-2xl">
            پیش‌نویس گزارش مبلغ
          </h2>
          <p className="text-sm text-[var(--ink-soft)] leading-7">
            {typeId === "mst-base"
              ? "قالب اکسل عملیات: یک ردیف به ازای هر مبلغ؛ برچسب بعد خانوار از جدول تعریف مبلغ. گزارش خودکار بارگذاری نمی‌شود — «پیش‌نمایش» را بزنید."
              : "خلاصهٔ تعداد افراد به تفکیک مبلغ. برای بارگذاری گزارش، «پیش‌نمایش» را بزنید."}
          </p>
          <NavButtons
            onPrev={goPrev}
            actionLabel="پیش‌نمایش"
            actionPrimary={!familyMoneyReport.length && !moneyHist.length}
            actionDisabled={!trId}
            busy={navLocked}
            actionBusy={busy}
            onAction={async () => {
              if (!trId) return;
              setBusy(true);
              setError(null);
              try {
                await refreshReview(trId, familyAliveOnly);
              } finally {
                setBusy(false);
              }
            }}
            nextLabel="ادامه"
            nextDisabled={!trId || payedRows <= 0}
            onNext={goNext}
          >
            {typeId === "mst-base" ? (
              <button
                type="button"
                role="switch"
                aria-checked={familyAliveOnly}
                disabled={busy || !trId}
                title="فقط در قید حیات"
                className={`ui-switch shrink-0 ${familyAliveOnly ? "ui-switch--on" : ""}`}
                style={{ width: "auto", minHeight: "2rem", padding: "0.25rem 0.5rem" }}
                onClick={async () => {
                  if (busy || !trId) return;
                  const next = !familyAliveOnly;
                  setFamilyAliveOnly(next);
                  if (!familyMoneyReport.length) return;
                  setBusy(true);
                  setError(null);
                  try {
                    await refreshReview(trId, next);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <span className="ui-switch__track" aria-hidden>
                  <span className="ui-switch__thumb" />
                </span>
                <span className="ui-switch__state">فقط در قید حیات</span>
              </button>
            ) : null}
            {cancelTxnBtn}
          </NavButtons>
          <div className="space-y-4">
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="rounded-xl border border-[var(--line)] p-3">
                <div className="text-xs text-[var(--ink-soft)]">
                  فوت‌شدگان (حذف از محاسبه)
                </div>
                <div className="font-semibold mt-1 text-lg">
                  {deadCount.toLocaleString("fa-IR")}
                </div>
              </div>
              <div className="rounded-xl border border-[var(--line)] p-3">
                <div className="text-xs text-[var(--ink-soft)]">
                  جمع مبلغ فوت‌شدگان
                </div>
                <div className="font-semibold mt-1 text-lg">
                  {deadMoneySum.toLocaleString("fa-IR")}
                </div>
              </div>
            </div>

            {personReport ? (
              <div>
                <MostamariPersonReportTable report={personReport} />
                <p className="text-[11px] text-[var(--ink-soft)] mt-2 leading-5">
                  فرم گزارش در یک جدول، با صفحه‌بندی ۵تایی، و خلاصه تعداد و
                  مبلغ هر محل تأمین در انتها. دانلود اکسل کامل از دیسکت.
                </p>
              </div>
            ) : null}

            {multiSupplyReport ? (
              <MostamariMultiSupplyReportTable report={multiSupplyReport} />
            ) : null}

            {typeId === "mst-base" ? (
              <>
                <div className="text-sm font-semibold text-center mb-2">
                  {(() => {
                    const shamsi = isoToShamsi(date);
                    if (!shamsi) return "گزارش مستمری";
                    const month =
                      JALALI_MONTHS_FA[shamsi.jm - 1] || String(shamsi.jm);
                    const yearFa = String(shamsi.jy).replace(
                      /\d/g,
                      (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]!,
                    );
                    return `گزارش مستمری ${month} ${yearFa}`;
                  })()}
                </div>
                <p className="text-[11px] text-[var(--ink-soft)] mb-2">
                  {familyMoneyReport.length
                    ? familyAliveOnly
                      ? "فقط افراد در قید حیات نمایش داده می‌شوند."
                      : "همه ردیف‌های تراکنش نمایش داده می‌شوند."
                    : "هنوز گزارشی بارگذاری نشده — «پیش‌نمایش» را بزنید."}
                </p>
                {busy && !familyMoneyReport.length ? (
                  <LoadingBlock label="بارگذاری گزارش مستمری…" />
                ) : familyMoneyReport.length ? (
                  <div className="requests-table w-full border border-[var(--line)] rounded-xl overflow-x-auto">
                    <table className="data">
                      <thead>
                        <tr>
                          <th>ردیف</th>
                          <th>بعد خانوار</th>
                          <th>تعداد</th>
                          <th>مبلغ</th>
                          <th>جمع</th>
                        </tr>
                      </thead>
                      <tbody>
                        {familyMoneyReport.map((r, i) => (
                          <tr key={`${r.familyBucket}-${r.Money}-${i}`}>
                            <td>{(i + 1).toLocaleString("fa-IR")}</td>
                            <td>{r.familyLabel}</td>
                            <td dir="ltr">
                              {r.cnt.toLocaleString("fa-IR")}
                            </td>
                            <td dir="ltr">
                              {r.Money.toLocaleString("fa-IR")}
                            </td>
                            <td dir="ltr">
                              {r.totalMoney.toLocaleString("fa-IR")}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="font-semibold border-t border-[var(--line)]">
                          <td>جمع</td>
                          <td />
                          <td dir="ltr">
                            {familyAliveTotal.toLocaleString("fa-IR")}
                          </td>
                          <td />
                          <td dir="ltr">
                            {familyMoneyGrandTotal.toLocaleString("fa-IR")}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                ) : (
                  <p className="text-xs text-[var(--ink-soft)]">
                    گزارشی یافت نشد — «پیش‌نمایش» را بزنید یا محاسبه را دوباره اجرا
                    کنید.
                  </p>
                )}
              </>
            ) : !personReport ? (
              busy && !moneyHist.length ? (
                <LoadingBlock label="بارگذاری گزارش…" />
              ) : moneyHist.length ? (
                (() => {
                  const histCntTotal = moneyHist.reduce(
                    (s, r) => s + Number(r.cnt || 0),
                    0,
                  );
                  const histMoneyTotal = moneyHist.reduce(
                    (s, r) =>
                      s + Number(r.cnt || 0) * Number(r.Money || 0),
                    0,
                  );
                  return (
                    <div className="space-y-2">
                      <div className="text-sm font-semibold mb-2">
                        توزیع مبلغ
                      </div>
                      <div className="requests-table w-full border border-[var(--line)] rounded-xl overflow-x-auto">
                        <table className="data">
                          <thead>
                            <tr>
                              <th>ردیف</th>
                              <th>تعداد</th>
                              <th>مبلغ</th>
                              <th>جمع</th>
                            </tr>
                          </thead>
                          <tbody>
                            {moneyHist.map((r, i) => {
                              const cnt = Number(r.cnt || 0);
                              const money = Number(r.Money || 0);
                              const rowTotal = cnt * money;
                              return (
                                <tr key={`${money}-${cnt}-${i}`}>
                                  <td>
                                    {(i + 1).toLocaleString("fa-IR")}
                                  </td>
                                  <td dir="ltr">
                                    {cnt.toLocaleString("fa-IR")}
                                  </td>
                                  <td dir="ltr">
                                    {money.toLocaleString("fa-IR")}
                                  </td>
                                  <td dir="ltr">
                                    {rowTotal.toLocaleString("fa-IR")}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                          <tfoot>
                            <tr className="font-semibold border-t border-[var(--line)]">
                              <td>جمع کل</td>
                              <td dir="ltr">
                                {histCntTotal.toLocaleString("fa-IR")}
                              </td>
                              <td />
                              <td dir="ltr">
                                {histMoneyTotal.toLocaleString("fa-IR")}
                              </td>
                            </tr>
                          </tfoot>
                        </table>
                      </div>
                    </div>
                  );
                })()
              ) : (
                <p className="text-xs text-[var(--ink-soft)]">
                  گزارشی یافت نشد — «پیش‌نمایش» را بزنید یا محاسبه را دوباره
                  اجرا کنید. فرم گزارش افراد فقط برای ۵۱/۵۲/۵۳ است.
                </p>
              )
            ) : null}
          </div>
        </div>
      ) : null}

      {step === "ibn" ? (
        <div className="panel p-5 space-y-4">
          <h2 className="font-[family-name:var(--font-display)] text-2xl">
            بررسی شباهای تکراری
          </h2>
          <p className="text-sm text-[var(--ink-soft)] leading-7">
            قبل از لیست پرداخت حق پرستاری و امداد، مطمئن شوید یک شماره حساب برای چند نفر
            تکرار نشده باشد؛ در غیر این صورت ممکن است به یک نفر بیش از یک‌بار پرداخت شود.
          </p>
          <NavButtons
            onPrev={goPrev}
            actionLabel="بررسی شباهای تکراری"
            actionPrimary
            busy={navLocked}
            actionBusy={busy}
            onAction={async () => {
              setBusy(true);
              setError(null);
              try {
                await loadIbnDup();
              } finally {
                setBusy(false);
              }
            }}
            nextLabel="ادامه"
            onNext={goNext}
          >
            {cancelTxnBtn}
          </NavButtons>
          {!ibnChecked ? (
            <p className="text-xs text-[var(--ink-soft)]">
              هنوز بررسی انجام نشده — دکمهٔ بالا را بزنید.
            </p>
          ) : ibnRows.length === 0 ? (
            <p className="text-sm text-[var(--brand)]">حساب تکراری یافت نشد.</p>
          ) : (
            <FaDataTable
              columns={Object.keys(ibnRows[0]!)}
              columnTitles={{ AccountNumber: "شماره حساب", dupCount: "تعداد تکرار" }}
              rows={ibnRows.slice((ibnPage - 1) * 10, ibnPage * 10)}
              empty="—"
              page={ibnPage}
              totalPages={Math.max(1, Math.ceil(ibnRows.length / 10))}
              total={ibnRows.length}
              onPageChange={setIbnPage}
            />
          )}
        </div>
      ) : null}

      {step === "payList" ? (
        <div className="panel p-5 space-y-4">
          <h2 className="font-[family-name:var(--font-display)] text-2xl">لیست پرداخت</h2>
          <p className="text-sm text-[var(--ink-soft)] leading-7">
            پیش‌نمایش مستمری‌بگیران این تراکنش. دانلود فایل پس از تایید در مرحله بعد فعال
            می‌شود.
          </p>
          <div className="flex flex-wrap items-center gap-2 w-full">
            <button
              type="button"
              className="btn btn-ghost"
              disabled={navLocked}
              onClick={goPrev}
            >
              قبلی
            </button>
            <button
              type="button"
              className={`btn ${listActionActive === "load" ? "btn-primary" : "btn-ghost"}`}
              disabled={!trId || listLoading}
              onClick={() => {
                if (!trId) return;
                setListActionActive("load");
                void loadList(trId, 1, listPageSize);
              }}
            >
              {listLoading ? <LoadingSpinner size="sm" inline /> : null}
              بارگذاری لیست
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={!trId || payedRows <= 0 || navLocked}
              onClick={() => {
                setListActionActive(null);
                goNext();
              }}
            >
              ادامه
            </button>
            <label className="text-sm flex items-center gap-2 ms-auto shrink-0">
              <span>تعداد در هر صفحه</span>
              <select
                className="btn btn-ghost"
                value={listPageSize}
                disabled={listLoading || !trId}
                onChange={(e) => {
                  const n = Number(e.target.value) || 10;
                  setListPageSize(n);
                  setListActionActive("load");
                  if (trId) void loadList(trId, 1, n);
                }}
              >
                {PAGE_SIZE_OPTIONS.map((n) => (
                  <option key={n} value={n}>
                    {n.toLocaleString("fa-IR")}
                  </option>
                ))}
              </select>
            </label>
            {cancelTxnBtn}
          </div>
          <FaDataTable
            columns={listColumns}
            columnTitles={listColumnTitlesFa}
            rows={listRows}
            empty="ردیفی نیست — «بارگذاری لیست» را بزنید"
            page={listPage}
            totalPages={listTotalPages}
            total={listTotal}
            loading={listLoading}
            onPageChange={(p) => {
              if (!trId) return;
              void loadList(trId, p, listPageSize);
            }}
          />
        </div>
      ) : null}

      {step === "pairSync" ? (
        <div className="panel p-5 space-y-4">
          <h2 className="font-[family-name:var(--font-display)] text-2xl">
            هم‌ترازی مستمری و افزایش
          </h2>
          <p className="text-sm text-[var(--ink-soft)] leading-7">
            اختیاری. افراد یا مبالغی که فقط در یکی از دو تراکنش هستند را ببینید. یکسان‌سازی
            نهایی پس از ساعت کاری و خارج از این صفحه انجام می‌شود.
          </p>
          <div className="field max-w-xs">
            <label htmlFor="peer-tr">شماره تراکنش جفت</label>
            <input
              id="peer-tr"
              dir="ltr"
              value={peerTrId}
              onChange={(e) => setPeerTrId(e.target.value.replace(/\D/g, ""))}
              placeholder="مثلاً 10628"
            />
          </div>
          <NavButtons
            onPrev={goPrev}
            optional
            onSkip={skipOptional}
            actionLabel="مقایسه"
            actionPrimary
            actionDisabled={!trId || !peerTrId}
            busy={navLocked}
            actionBusy={busy}
            onAction={() => void runPairDiff()}
            nextLabel="ادامه"
            onNext={goNext}
          >
            {cancelTxnBtn}
          </NavButtons>
          {pairOnlyA.length || pairOnlyB.length || pairMoney.length ? (
            <div className="space-y-3">
              <div>
                <div className="text-sm font-semibold mb-1">فقط در #{trId}</div>
                <FaDataTable
                  columns={pairOnlyA[0] ? Object.keys(pairOnlyA[0]) : ["PersonId"]}
                  rows={pairOnlyA}
                  empty="—"
                />
              </div>
              <div>
                <div className="text-sm font-semibold mb-1">فقط در جفت</div>
                <FaDataTable
                  columns={pairOnlyB[0] ? Object.keys(pairOnlyB[0]) : ["PersonId"]}
                  rows={pairOnlyB}
                  empty="—"
                />
              </div>
              <div>
                <div className="text-sm font-semibold mb-1">مغایرت مبلغ</div>
                <FaDataTable
                  columns={pairMoney[0] ? Object.keys(pairMoney[0]) : ["NID"]}
                  rows={pairMoney}
                  empty="—"
                />
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {step === "bankPrep" ? (
        <div className="panel p-5 space-y-4">
          <h2 className="font-[family-name:var(--font-display)] text-2xl">تهیه دیسکت بانک</h2>
          <p className="text-sm text-[var(--ink-soft)] leading-7">
            دانلود دیسکت پیش‌نویس برای بررسی در سامانه محب. پس از تایید، ردیف‌های
            برگشتی محب به جدول اصلی نوشته نمی‌شوند.
          </p>
          {!approved && !canDownloadDiskette ? (
            <p className="text-sm text-[#8a6d1d] bg-[#fff8e6] rounded-xl px-4 py-3">
              برای دانلود پیش‌نویس، دسترسی «دانلود پیش‌نویس» یا «دانلود دیسکت» لازم است.
            </p>
          ) : null}
          {!approved && canDownloadDiskette ? (
            <p className="text-sm text-[var(--brand)] bg-[#e8f6f4] rounded-xl px-4 py-3">
              پیش‌نویس — دیسکت را دانلود کنید و در مرحله بعد فایل خطای محب را بارگذاری کنید.
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="btn btn-ghost"
              disabled={navLocked}
              onClick={goPrev}
            >
              قبلی
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={navLocked}
              onClick={() => {
                setBankActionActive(null);
                skipOptional();
              }}
            >
              رد شدن از مرحله اختیاری
            </button>
            <button
              type="button"
              className={`btn ${bankActionActive === "download" || bankModalOpen ? "btn-primary" : "btn-ghost"}`}
              disabled={!canDownloadDiskette || exportBusy || busy}
              title="دانلود دیسکت — CSV / اکسل / TSV / متن بانک"
              onClick={openBankModal}
            >
              دانلود دیسکت
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={navLocked}
              onClick={() => {
                setBankActionActive(null);
                goNext();
              }}
            >
              ادامه
            </button>
            {cancelTxnBtn ? (
              <span className="ms-auto inline-flex">{cancelTxnBtn}</span>
            ) : null}
          </div>
          {bankToken ? (
            <p className="text-xs text-[var(--brand)]" dir="ltr">
              FileName: {bankToken}
            </p>
          ) : null}
        </div>
      ) : null}

      {step === "moheb" ? (
        <div className="space-y-3">
          <MohebReturnStep
            family="mostamari"
            trId={trId}
            locked={navLocked}
            requirePartitionRecheck={!approved}
            onPrev={goPrev}
            onNext={() => {
              if (!approved) {
                setError("ابتدا در سامانه محب حواله را ارسال کنید");
                return;
              }
              setStep("zihesab");
            }}
            confirmWritesToMain={!approved}
            havalehSent={approved}
            sendBlocked={busy || !trId || !canApproveAccess}
            onSendHavaleh={async () => {
              if (!trId || !typeId || approved) return approved;
              const data = await post({
                action: "approve",
                trId,
                typeId,
                yearMonth,
              });
              if (!data) return false;
              if (data.promoting) {
                setMsg(data.message || "ارتقا در پس‌زمینه شروع شد");
                return false;
              }
              setApproved(true);
              setZihesabApproved(false);
              setPaySource("live");
              setMsg("حواله بانکی در محب زده شد");
              return true;
            }}
            cancelButton={cancelTxnBtn}
            downloadButton={
              canDownloadDiskette ? (
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={exportBusy || busy}
                  onClick={openBankModal}
                >
                  {exportBusy ? <LoadingSpinner size="sm" inline /> : null}
                  {approved ? "دانلود دیسکت" : "دانلود پیش‌نویس"}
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
            ردیف‌هایی که در سامانه محب کنار گذاشته شده‌اند را ببینید. بعد از تایید، نامه و دیسکت ارسال می‌شود.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn btn-ghost" onClick={() => setStep("moheb")}>
              قبلی
            </button>
            {zihesabApproved ? (
              <button type="button" className="btn btn-ghost" onClick={() => setStep("letterSend")}>
                ادامه به ارسال نامه
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy || !trId || !canApproveAccess || !approved}
                onClick={() => {
                  void (async () => {
                    if (!trId) return;
                    const data = await post({ action: "zihesab-approve", trId });
                    if (!data) return;
                    setZihesabApproved(true);
                    setMsg(data.message || "تایید ذی‌حساب ثبت شد");
                    setStep("letterSend");
                  })();
                }}
              >
                تایید ذی‌حساب
              </button>
            )}
          </div>
          <p className="text-sm">
            ردیف کنارگذاشته: {zihesabRows.length.toLocaleString("fa-IR")}
          </p>
        </div>
      ) : null}

      {step === "finalApprove" ? (
        <div className="space-y-4">
          <div className="panel p-5 space-y-2">
            <h2 className="font-[family-name:var(--font-display)] text-2xl">عدم تطابق محب</h2>
            <p className="text-sm text-[var(--ink-soft)] leading-7">
              تعداد ردیف‌هایی که در مرحله محب به‌عنوان برگشتی ذخیره شده‌اند و در پیش‌نویس زیر نیستند.
            </p>
            <p className="text-3xl font-semibold">
              {mohebMismatchCount == null
                ? "…"
                : mohebMismatchCount.toLocaleString("fa-IR")}
            </p>
          </div>
          <div className="panel p-5 space-y-4">
            <h2 className="font-[family-name:var(--font-display)] text-2xl">لیست پرداخت</h2>
            <p className="text-sm text-[var(--ink-soft)] leading-7">
              پیش‌نویس این تراکنش بدون ردیف‌های عدم تطابق محب.
            </p>
            <div className="flex flex-wrap items-center gap-2 w-full">
              <button
                type="button"
                className="btn btn-ghost"
                disabled={navLocked}
                onClick={goPrev}
              >
                قبلی
              </button>
              <button
                type="button"
                className={`btn ${listActionActive === "load" ? "btn-primary" : "btn-ghost"}`}
                disabled={!trId || listLoading}
                onClick={() => {
                  if (!trId) return;
                  setListActionActive("load");
                  void loadList(trId, 1, listPageSize, true);
                }}
              >
                {listLoading ? <LoadingSpinner size="sm" inline /> : null}
                بارگذاری لیست
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={!trId || navLocked}
                onClick={goNext}
              >
                ادامه به تایید و ارتقا
              </button>
              <label className="text-sm flex items-center gap-2 ms-auto shrink-0">
                <span>تعداد در هر صفحه</span>
                <select
                  className="btn btn-ghost"
                  value={listPageSize}
                  disabled={listLoading || !trId}
                  onChange={(e) => {
                    const n = Number(e.target.value) || 10;
                    setListPageSize(n);
                    setListActionActive("load");
                    if (trId) void loadList(trId, 1, n, true);
                  }}
                >
                  {PAGE_SIZE_OPTIONS.map((n) => (
                    <option key={n} value={n}>
                      {n.toLocaleString("fa-IR")}
                    </option>
                  ))}
                </select>
              </label>
              {cancelTxnBtn}
            </div>
            <FaDataTable
              columns={listColumns}
              columnTitles={listColumnTitlesFa}
              rows={listRows}
              empty="ردیفی نیست — «بارگذاری لیست» را بزنید"
              page={listPage}
              totalPages={listTotalPages}
              total={listTotal}
              loading={listLoading}
              onPageChange={(p) => {
                if (!trId) return;
                void loadList(trId, p, listPageSize, true);
              }}
            />
          </div>
        </div>
      ) : null}

      {step === "letterSend" || step === "approve" ? (
        <div className="panel p-5 space-y-4">
          <h2 className="font-[family-name:var(--font-display)] text-2xl">
            ارسال نامه
          </h2>
          <p className="text-sm text-[var(--ink-soft)] leading-7">
            پس از تایید ذی‌حساب، نامه پرداخت با خلاصه محل تأمین و مبلغ قابل دانلود است.
            دیسکت همین مرحله با اصلاحات پیش‌پردازش و سیاح قابل دانلود است.
            {yearMonth ? (
              <>
                {" "}
                · دوره: <span dir="ltr">{yearMonth}</span>
                {selectedType?.shortFa ? ` · ${selectedType.shortFa}` : ""}
              </>
            ) : null}
          </p>
          {ky === "CANCELLED" ? (
            <p className="text-sm text-[var(--bad)]">این تراکنش کنسل‌شده علامت خورده است.</p>
          ) : null}
          {approved ? (
            <p className="text-sm text-[var(--brand)]">
              تایید شده — برگشتی‌های محب فقط وقتی از جدول اصلی کم می‌شوند که پیش‌نویس بدون آن‌ها ارتقا یابد، یا بعد از تایید حذف آن‌ها را تایید کنید.
            </p>
          ) : null}
          {!approved &&
          ky !== "CANCELLED" &&
          !hasDraftRows &&
          !hasLiveRows &&
          payedRows <= 0 ? (
            <p className="text-sm text-[#8a6d1d] bg-[#fff8e6] rounded-xl px-4 py-3">
              هنوز محاسبه‌ای نوشته نشده — اول مرحلهٔ «محاسبه» را کامل کنید؛ تا آن زمان تایید
              غیرفعال است.
            </p>
          ) : null}
          {approveRunning ? (
            <div className="rounded-xl border border-[var(--line)] bg-white px-4 py-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>در حال تایید…</span>
                <span className="font-mono text-xs text-[var(--ink-soft)]" dir="ltr">
                  {Math.round(approvePct).toLocaleString("fa-IR")}٪
                  {approveElapsed
                    ? ` · ${approveElapsed.toLocaleString("fa-IR")}ث`
                    : ""}
                  {approveRows != null
                    ? ` · ${approveRows.toLocaleString("fa-IR")} ردیف`
                    : ""}
                </span>
              </div>
              <div
                className="h-2 rounded-full bg-[#e8eef4] overflow-hidden"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(approvePct)}
              >
                <div
                  className="h-full rounded-full bg-[var(--brand)] transition-[width] duration-500"
                  style={{ width: `${Math.min(100, Math.max(0, approvePct))}%` }}
                />
              </div>
              <p className="text-[11px] text-[var(--ink-soft)]">
                ممکن است چند دقیقه طول بکشد — صفحه را نبندید.
              </p>
            </div>
          ) : null}
          <div className="flex flex-wrap items-center gap-2 w-full">
            <button
              type="button"
              className="btn btn-ghost"
              disabled={navLocked}
              onClick={goPrev}
            >
              قبلی
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={!trId || exportBusy}
              onClick={() => {
                if (!trId) return;
                void import("@/lib/browser-download").then(({ downloadUrlAsFile }) =>
                  downloadUrlAsFile(
                    `/api/wizard/mostamari/letter?trId=${trId}`,
                    `mostamari-letter-${trId}.docx`,
                  ),
                );
              }}
            >
              دانلود نامه
            </button>
            <button
              type="button"
              className={`btn ${listActionActive === "load" ? "btn-primary" : "btn-ghost"}`}
              disabled={!trId || listLoading || approveRunning}
              onClick={() => {
                if (!trId) return;
                setListActionActive("load");
                void loadList(trId, 1, listPageSize);
              }}
            >
              {listLoading ? <LoadingSpinner size="sm" inline /> : null}
              بارگذاری لیست
            </button>
            {step === "approve" && !approved ? (
              <button
                id="mostamari-approve-btn"
                type="button"
                className="btn btn-primary"
                disabled={
                  !trId ||
                  !typeId ||
                  !labOk ||
                  yearMonth.length !== 6 ||
                  approveRunning ||
                  ky === "CANCELLED" ||
                  (calcDraft ? !hasDraftRows && !hasLiveRows : payedRows <= 0)
                }
                onClick={() => {
                  void (async () => {
                    if (!trId || !typeId) return;
                    if (approved || ky === "CANCELLED" || approveRunning) return;
                    if (
                      calcDraft ? !hasDraftRows && !hasLiveRows : payedRows <= 0
                    ) {
                      setError("قبل از تایید باید محاسبه نوشته شده باشد.");
                      return;
                    }
                    if (!mohebWriteConfirmed.current) {
                      try {
                        const res = await fetch(
                          `/api/wizard/moheb-return?family=mostamari&trId=${trId}`,
                        );
                        const summaryData = await res.json().catch(() => ({}));
                        const summary = summaryData?.paySummary;
                        if (
                          res.ok &&
                          summaryData.ok &&
                          summary &&
                          Number(summary.unresolvedCount || 0) > 0
                        ) {
                          setMohebPaySummary({
                            unresolvedCount: Number(summary.unresolvedCount || 0),
                            unresolvedMoney: Number(summary.unresolvedMoney || 0),
                            excludedRows: Number(summary.excludedRows || 0),
                            excludedMoney: Number(summary.excludedMoney || 0),
                            payableRows: Number(summary.payableRows || 0),
                            payableMoney: Number(summary.payableMoney || 0),
                          });
                          setMohebWriteOpen(true);
                          return;
                        }
                      } catch {
                        /* approve can continue if the Moheb summary cannot be read */
                      }
                    }
                    mohebWriteConfirmed.current = false;
                    const data = await post({
                      action: "approve",
                      trId,
                      typeId,
                      yearMonth,
                    });
                    if (!data) return;
                    if (data.fileName) setBankToken(String(data.fileName));

                    if (data.promoting) {
                      setApproveRunning(true);
                      setApprovePct(2);
                      setApproveElapsed(0);
                      setApproveRows(null);
                      setMsg(data.message || "ارتقا در پس‌زمینه شروع شد");
                      const started = Date.now();
                      const expectedSec = 180;
                      const tick = window.setInterval(() => {
                        const elapsed = Math.floor((Date.now() - started) / 1000);
                        setApproveElapsed(elapsed);
                        setApprovePct((prev) => {
                          const timePct =
                            92 *
                            (1 - Math.exp(-elapsed / Math.max(45, expectedSec)));
                          return Math.max(prev, Math.min(92, timePct));
                        });
                      }, 1000);
                      const poll = window.setInterval(() => {
                        void (async () => {
                          try {
                            const res = await fetch(
                              `/api/wizard/mostamari?action=approve-progress&trId=${trId}`,
                            );
                            const prog = await res.json().catch(() => ({}));
                            if (!res.ok || !prog.ok) return;
                            if (prog.promotedRows != null) {
                              setApproveRows(Number(prog.promotedRows));
                            }
                            if (prog.failed) {
                              window.clearInterval(tick);
                              window.clearInterval(poll);
                              setApproveRunning(false);
                              setError(
                                prog.description ||
                                  "ارتقا پیش‌نویس ناموفق — جزئیات در Description تراکنش",
                              );
                              return;
                            }
                            if (prog.approved) {
                              window.clearInterval(tick);
                              window.clearInterval(poll);
                              setApprovePct(100);
                              setApproved(true);
                              setKy(prog.ky || selectedType?.ky || null);
                              setPaySource("live");
                              setApproveRunning(false);
                              setMsg(
                                `تایید شد — Ky=${prog.ky || selectedType?.ky || ""} · اکنون دانلود دیسکت فعال است`,
                              );
                              if (trId) void loadList(trId, 1, listPageSize);
                            } else if (prog.hasLive || prog.donePromote) {
                              setApprovePct((p) => Math.max(p, 85));
                            }
                          } catch {
                            /* ignore while promote holds locks */
                          }
                        })();
                      }, 3000);
                      return;
                    }

                    setApproved(true);
                    setKy(data.ky || selectedType?.ky || null);
                    setMsg(
                      `تایید شد — Ky=${data.ky || selectedType?.ky || ""} · اکنون دانلود دیسکت فعال است`,
                    );
                    const pending = Number(data.mohebLivePending || 0);
                    if (
                      pending > 0 &&
                      window.confirm(
                        `تراکنش تایید شد، اما از قبل در جدول اصلی نوشته شده بود.\n\n${pending.toLocaleString("fa-IR")} ردیف برگشتی محب هنوز در جدول اصلی است.\nآیا این برگشتی‌ها از ردیف‌های تاییدشده حذف شوند؟`,
                      )
                    ) {
                      await fetch("/api/wizard/moheb-return", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          family: "mostamari",
                          trId,
                          action: "exclude-live",
                        }),
                      });
                    }
                    if (trId) void loadList(trId, 1, listPageSize);
                  })();
                }}
              >
                {approveRunning ? <LoadingSpinner size="sm" inline /> : null}
                {approveRunning ? "در حال ارتقا…" : "تایید و ارتقا"}
              </button>
            ) : (
              <button
                type="button"
                className={`btn ${bankActionActive === "download" || bankModalOpen ? "btn-primary" : "btn-ghost"}`}
                disabled={!canDownloadDiskette || exportBusy || busy}
                title="دانلود دیسکت — CSV / اکسل / TSV / متن بانک"
                onClick={openBankModal}
              >
                {exportBusy ? <LoadingSpinner size="sm" inline /> : null}
                دانلود دیسکت
              </button>
            )}
            <button
              type="button"
              className="btn btn-ghost"
              disabled={!approved || approveRunning || navLocked}
              onClick={() => {
                setListActionActive(null);
                goNext();
              }}
            >
              ادامه
            </button>
            <button
              type="button"
              className="btn btn-ghost text-[var(--bad)]"
              disabled={busy || !trId || !labOk || approveRunning || approved}
              onClick={async () => {
                if (!trId) return;
                if (
                  !window.confirm(
                    "طبق سند عملیات: وقتی برای سقف بودجه دو تراکنش می‌سازید، تراکنش اول (لیست ناقص) را کنسل می‌کنید و لیست نهایی در تراکنش دوم می‌ماند. ادامه؟",
                  )
                ) {
                  return;
                }
                const data = await post({
                  action: "cancel",
                  trId,
                  typeId: typeId || "mst-base",
                });
                if (!data) return;
                setKy("CANCELLED");
                setApproved(false);
              }}
            >
              کنسل به‌خاطر سقف بودجه
            </button>
            <label className="text-sm flex items-center gap-2 ms-auto shrink-0">
              <span>تعداد در هر صفحه</span>
              <select
                className="btn btn-ghost"
                value={listPageSize}
                disabled={listLoading || !trId || approveRunning}
                onChange={(e) => {
                  const n = Number(e.target.value) || 10;
                  setListPageSize(n);
                  setListActionActive("load");
                  if (trId) void loadList(trId, 1, n);
                }}
              >
                {PAGE_SIZE_OPTIONS.map((n) => (
                  <option key={n} value={n}>
                    {n.toLocaleString("fa-IR")}
                  </option>
                ))}
              </select>
            </label>
            {cancelTxnBtn}
          </div>
          <FaDataTable
            columns={listColumns}
            columnTitles={listColumnTitlesFa}
            rows={listRows}
            empty={
              approved
                ? "ردیفی نیست — «بارگذاری لیست» را بزنید"
                : "پیش‌نویس را با «بارگذاری لیست» ببینید، سپس تایید کنید"
            }
            page={listPage}
            totalPages={listTotalPages}
            total={listTotal}
            loading={listLoading}
            onPageChange={(p) => {
              if (!trId) return;
              void loadList(trId, p, listPageSize);
            }}
          />
          {bankToken && approved ? (
            <p className="text-xs text-[var(--brand)]" dir="ltr">
              FileName: {bankToken}
            </p>
          ) : null}
        </div>
      ) : null}

      {step === "readyPay" || step === "postPay" ? (
        <div className="panel p-5 space-y-4">
          <h2 className="font-[family-name:var(--font-display)] text-2xl">آماده پرداخت</h2>
          {isLastStep ? txnDoneStatus : null}
          <p className="text-sm text-[var(--ink-soft)] leading-7">
            تراکنش تایید شده و برگشتی‌های محب از پرداخت کنار گذاشته شده‌اند. دیسکت را از اینجا بگیرید.
          </p>
          <NavButtons
            onPrev={goPrev}
            busy={navLocked}
            homeHref="/?family=mostamari"
            homeLabel="بازگشت به فهرست مستمری"
            nextLabel="پایان"
            onNext={() => {
              if (navLocked) return;
              setMsg("پایان مسیر مستمری");
              router.push("/?family=mostamari");
            }}
          >
            {cancelTxnBtn}
          </NavButtons>
          <div className="grid sm:grid-cols-2 gap-3">
            <Link
              href="/mostamari/returns"
              className="type-card text-right block no-underline text-inherit"
            >
              <div className="font-semibold">برگشتی‌ها</div>
              <div className="text-xs text-[var(--ink-soft)] mt-1 leading-5">
                ثبت مبالغ منفی پس از لیست برگشتی هدفمندی
              </div>
            </Link>
            <Link
              href="/settings/mostamari-rates"
              className="type-card text-right block no-underline text-inherit"
            >
              <div className="font-semibold">مبالغ و سقف سالانه</div>
              <div className="text-xs text-[var(--ink-soft)] mt-1 leading-5">
                به‌روزرسانی مبالغ و سقف استان‌ها در تنظیمات
              </div>
            </Link>
          </div>
        </div>
      ) : null}

      {bankModalOpen && trId ? (
        <MostamariDisketteDownloadDialog
          open={bankModalOpen}
          trId={trId}
          payedRowsHint={payedRows > 0 ? payedRows : listTotal}
          typeId={typeId || null}
          canDownload={canDownloadDiskette}
          onClose={() => setBankModalOpen(false)}
          onMessage={(m) => {
            setMsg(m);
            setError(null);
          }}
          onError={(m) => {
            setError(m);
            if (m) setMsg(null);
          }}
        />
      ) : null}

      {exportModalOpen ? (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="mostamari-export-title"
          onClick={() => !exportBusy && setExportModalOpen(false)}
        >
          <div
            className="w-full max-w-lg max-h-[85vh] overflow-hidden rounded-2xl bg-white shadow-xl border border-[var(--line)] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-[var(--line)] flex items-start justify-between gap-3 shrink-0">
              <div>
                <h2
                  id="mostamari-export-title"
                  className="font-semibold text-lg"
                >
                  دانلود لیست پرداخت
                </h2>
                <p className="text-xs text-[var(--ink-soft)] mt-1">
                  تعداد ردیف‌های لیست:{" "}
                  <span className="font-semibold text-[var(--ink)]">
                    {listCountBusy && !listTotalExact
                      ? "در حال شمارش…"
                      : listTotal.toLocaleString("fa-IR")}
                  </span>
                  {listTotalExact ? null : listCountBusy ? null : (
                    <span className="ms-1">(تقریبی تا پایان شمارش)</span>
                  )}
                </p>
              </div>
              <button
                type="button"
                className="btn btn-ghost text-xs"
                disabled={exportBusy}
                onClick={() => setExportModalOpen(false)}
              >
                بستن
              </button>
            </div>

            <div className="p-4 overflow-y-auto min-h-0 flex-1 space-y-4 text-sm">
              <div className="rounded-xl border border-[var(--line)] bg-[var(--paper)] px-3 py-2.5 space-y-1.5">
                <p className="text-xs font-semibold">پیشنهاد بر اساس تعداد ردیف</p>
                <p className="text-xs leading-6 text-[var(--ink-soft)]">
                  {!approved
                    ? "در حالت پیش‌نویس، قالب محب برای ارسال به سامانه محب انتخاب شده است."
                    : exportAdvice.reasonFa}
                </p>
                <p className="text-xs leading-6">
                  قالب پیشنهادی:{" "}
                  <span className="font-semibold">
                    {!approved
                      ? "فرمت محب (Excel)"
                      : MOSTAMARI_EXPORT_FORMATS.find(
                          (f) => f.id === exportAdvice.format,
                        )?.labelFa || exportAdvice.format}
                  </span>
                  {" — "}
                  زمان تقریبی: {exportAdvice.etaFa}
                </p>
                <p className="text-xs leading-6 text-[var(--ink-soft)]">
                  {exportAdvice.waitTipFa}
                </p>
                <button
                  type="button"
                  className="btn btn-ghost text-xs mt-1"
                  onClick={() =>
                    setExportFormat(!approved ? "moheb-xlsx" : exportAdvice.format)
                  }
                >
                  اعمال قالب پیشنهادی
                </button>
              </div>

              <fieldset className="space-y-2">
                <legend className="font-semibold text-sm mb-1">انتخاب قالب</legend>
                {MOSTAMARI_EXPORT_FORMATS.map((f) => {
                  const suggested = !approved
                    ? f.id === "moheb-xlsx"
                    : f.id === exportAdvice.format;
                  return (
                    <label
                      key={f.id}
                      className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 cursor-pointer ${
                        exportFormat === f.id
                          ? "border-[var(--accent)] bg-[var(--paper)]"
                          : "border-[var(--line)]"
                      }`}
                    >
                      <input
                        type="radio"
                        name="mostamari-export-format"
                        className="mt-1"
                        checked={exportFormat === f.id}
                        onChange={() => setExportFormat(f.id)}
                      />
                      <span className="min-w-0">
                        <span className="font-medium">
                          {f.labelFa}
                          {suggested ? (
                            <span className="ms-2 text-[10px] text-[var(--accent)]">
                              پیشنهادی
                            </span>
                          ) : null}
                        </span>
                        <span className="block text-xs text-[var(--ink-soft)] leading-5 mt-0.5">
                          {f.hintFa}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </fieldset>

              <div className="space-y-2">
                <p className="font-semibold text-sm">دانلود بر اساس شبا</p>
                <p className="text-xs text-[var(--ink-soft)] leading-5">
                  قالب انتخاب‌شده برای هر سه خروجی استفاده می‌شود. یکی از دکمه‌ها را بزنید.
                </p>
              </div>
            </div>

            <div className="px-4 py-3 border-t border-[var(--line)] flex flex-col gap-2">
              <div className="flex flex-wrap gap-2">
                {MOSTAMARI_EXPORT_IBN_SCOPES.map((scope) => (
                  <button
                    key={scope.id}
                    type="button"
                    className="btn btn-primary text-xs inline-flex items-center gap-1.5 flex-1 min-w-[8rem] justify-center"
                    disabled={exportBusy || !canDownloadDiskette}
                    title={scope.hintFa}
                    onClick={() =>
                      void startDisketteDownload(exportFormat, scope.id)
                    }
                  >
                    {scope.labelFa}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="btn btn-ghost text-xs self-end"
                disabled={exportBusy}
                onClick={() => setExportModalOpen(false)}
              >
                انصراف
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <OpenSupplyTxnModal
        open={openSupplyTxn}
        onClose={() => setOpenSupplyTxn(null)}
        onOpen={(href) => {
          setOpenSupplyTxn(null);
          router.push(href);
        }}
      />

      {createConfirmOpen ? (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="mst-create-confirm-title"
          onClick={() => !busy && setCreateConfirmOpen(false)}
        >
          <div
            className="panel w-full max-w-lg p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3
              id="mst-create-confirm-title"
              className="font-[family-name:var(--font-display)] text-xl"
            >
              تایید ایجاد تراکنش
            </h3>
            <p className="text-sm leading-7">
              آیا از ایجاد تراکنش برای{" "}
              {selectedTypes.length.toLocaleString("fa-IR")} نوع انتخاب‌شده
              مطمئن هستید؟
            </p>
            <ul className="max-h-56 overflow-auto space-y-2 rounded-xl border border-[var(--line)] bg-[var(--paper-2)] px-3 py-3 text-sm">
              {selectedTypes.map((t) => (
                <li key={t.id} className="leading-6">
                  <div className="font-medium">
                    {mostamariTypeSelectLabel(t)}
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
                onClick={() => void createMostamariTxn()}
              >
                {busy ? <LoadingSpinner size="sm" inline /> : null}
                بله، ایجاد کن
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {mohebWriteOpen && mohebPaySummary ? (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="mostamari-moheb-write-title"
          onClick={() => setMohebWriteOpen(false)}
        >
          <div
            className="panel w-full max-w-lg p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3
              id="mostamari-moheb-write-title"
              className="font-[family-name:var(--font-display)] text-xl"
            >
              برگشتی‌های تعیین‌نشده محب
            </h3>
            <p className="text-sm leading-7">
              {mohebPaySummary.unresolvedCount.toLocaleString("fa-IR")} برگشتی محب تعیین نشده باقی مانده است.
              این ردیف‌ها می‌مانند و از پرداخت کنار گذاشته می‌شوند. برای رفع مشکل باید وضعیت هر کدام را تعیین کنید.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-[var(--line)] p-3">
                <div className="text-xs text-[var(--ink-soft)]">مبلغ برگشتی تعیین‌نشده</div>
                <div className="font-semibold mt-1">
                  {mohebPaySummary.unresolvedMoney.toLocaleString("fa-IR")}
                </div>
              </div>
              <div className="rounded-xl border border-[var(--line)] p-3">
                <div className="text-xs text-[var(--ink-soft)]">ردیف کنارگذاشته‌شده</div>
                <div className="font-semibold mt-1">
                  {mohebPaySummary.excludedRows.toLocaleString("fa-IR")}
                </div>
              </div>
              <div className="rounded-xl border border-[var(--line)] p-3">
                <div className="text-xs text-[var(--ink-soft)]">ردیف قابل پرداخت</div>
                <div className="font-semibold mt-1">
                  {mohebPaySummary.payableRows.toLocaleString("fa-IR")}
                </div>
              </div>
              <div className="rounded-xl border border-[var(--line)] p-3">
                <div className="text-xs text-[var(--ink-soft)]">مبلغ قابل پرداخت</div>
                <div className="font-semibold mt-1">
                  {mohebPaySummary.payableMoney.toLocaleString("fa-IR")}
                </div>
              </div>
            </div>
            <p className="text-sm text-[var(--ink-soft)] leading-7">
              پس از کنار گذاشتن خطاهای تعیین‌نشده محب،{" "}
              {mohebPaySummary.payableRows.toLocaleString("fa-IR")} ردیف به مبلغ{" "}
              {mohebPaySummary.payableMoney.toLocaleString("fa-IR")} پرداخت می‌شود.
            </p>
            <div className="flex flex-wrap gap-2 justify-end">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setMohebWriteOpen(false)}
              >
                انصراف
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  mohebWriteConfirmed.current = true;
                  setMohebWriteOpen(false);
                  document.getElementById("mostamari-approve-btn")?.click();
                }}
              >
                ادامه و نوشتن در جدول اصلی
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
