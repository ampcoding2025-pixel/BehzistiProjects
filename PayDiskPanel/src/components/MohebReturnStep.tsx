"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { TablePager } from "@/components/TablePager";
import { DISKETTE_PART_SIZE } from "@/lib/lab/diskette-part-size";

type MohebRow = {
  rowNo: number;
  returnId?: number | null;
  disketteRow?: number | null;
  fileRow?: number | null;
  partNo?: number | null;
  partRow?: number | null;
  partSize?: number | null;
  firstName: string;
  lastName: string;
  nid: string;
  sheba: string;
  account: string;
  money: number | null;
  supplyOrCenter: string;
  errorText: string;
  matched: boolean;
  label: string;
  decisionStatus?: "pending" | "approved" | "removed";
  resolveStatus?: string;
  resolveNote?: string;
  province?: string;
  centerId?: string;
  tel?: string;
  address?: string;
  email?: string;
  reviewStep?: string;
};

type SayahErrorRow = {
  centerId: string;
  title: string;
  rawNid: string;
  rawSheba: string;
  correctedNid: string;
  correctedSheba: string;
  downloadSheba: string;
  rawMatched?: boolean | null;
  correctedMatched?: boolean | null;
  resolvedByPreprocess?: boolean;
  fromPreprocess?: boolean;
  missingOrBroken?: boolean;
  label: string;
  reason: string;
  solution?: string;
  sayahMessage?: string;
  stayedMismatch: boolean;
};

function contactText(row: MohebRow) {
  const parts = [row.tel, row.email, row.address]
    .map((part) => String(part || "").trim())
    .filter((part) => {
      if (!part || part === "0" || part === "-" || part.toLowerCase() === "null") return false;
      const digits = part.replace(/\D/g, "");
      return !(digits.length >= 6 && /^(\d)\1+$/.test(digits) && !part.includes("@"));
    });
  return parts.join(" · ") || "—";
}

const PAGE_SIZE = 10;

function faNum(n: number) {
  return n.toLocaleString("fa-IR");
}

function commentDraftsFor(rows: MohebRow[]) {
  const drafts: Record<number, string> = {};
  for (const row of rows) {
    if (row.returnId) drafts[row.returnId] = row.resolveNote || "";
  }
  return drafts;
}

function digits(value: string) {
  return String(value || "").replace(/\D/g, "");
}

function shebaKey(value: string) {
  return String(value || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

type DiskettePartitionState = {
  partSize: number;
  partCount: number;
  rejectedParts: number[];
  recheckPending: boolean;
  redownloaded: boolean;
  ibnScope?: string;
  nationScope?: string;
};

function mohebDetermined(row: MohebRow) {
  if (row.decisionStatus === "approved" || row.decisionStatus === "removed") return true;
  return !row.matched && row.resolveStatus === "resolved";
}

function mohebStatusLabel(row: MohebRow, writtenToMain: boolean) {
  if (row.decisionStatus === "approved") {
    if (!row.matched) return "رفع شد و خطای محب نگه داشته شد";
    return writtenToMain
      ? "رفع شد و به جدول اصلی افزوده شد"
      : "رفع شد و به جدول اصلی افزوده می‌شود";
  }
  if (row.decisionStatus === "removed") return "از پرداخت حذف شد";
  if (!row.matched && row.resolveStatus === "resolved") return "رفع شد";
  return "تعیین نشده";
}

type MohebPaySummary = {
  unresolvedCount: number;
  unresolvedMoney: number;
  excludedRows: number;
  excludedMoney: number;
  payableRows: number;
  payableMoney: number;
  sayahFixedPayableMoney?: number;
  sayahFixedCenters?: number;
  sayahPrevented?: number;
  sayahPotential?: number;
  sayahReduction?: number;
};

function postMohebForm(
  body: FormData,
  onProgress: (pct: number, label: string) => void,
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/wizard/moheb-return");
    xhr.withCredentials = true;
    xhr.upload.onprogress = (event) => {
      if (!event.lengthComputable || event.total <= 0) {
        onProgress(35, "در حال بارگذاری فایل");
        return;
      }
      const pct = Math.min(88, Math.round((event.loaded / event.total) * 88));
      onProgress(Math.max(8, pct), "در حال بارگذاری فایل");
    };
    xhr.upload.onload = () => onProgress(92, "در حال تطبیق فایل با لیست پرداخت");
    xhr.onload = () => {
      onProgress(100, "تطبیق تمام شد");
      let data: Record<string, unknown> = {};
      try {
        data = JSON.parse(xhr.responseText || "{}") as Record<string, unknown>;
      } catch {
        data = {};
      }
      resolve({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status, data });
    };
    xhr.onerror = () => reject(new Error("خطای شبکه در بارگذاری فایل محب"));
    onProgress(6, "در حال بارگذاری فایل");
    xhr.send(body);
  });
}

function sayahMatchesMoheb(sayah: SayahErrorRow, moheb: MohebRow, family: "mostamari" | "yarane") {
  if (family === "yarane" && moheb.centerId && sayah.centerId) {
    return moheb.centerId === sayah.centerId;
  }
  const mohebNid = digits(moheb.nid);
  const sayahNids = [sayah.rawNid, sayah.correctedNid].map(digits).filter(Boolean);
  const mohebSheba = shebaKey(moheb.sheba || moheb.account);
  const sayahShebas = [sayah.rawSheba, sayah.correctedSheba, sayah.downloadSheba]
    .map(shebaKey)
    .filter(Boolean);
  const nidHit = !!mohebNid && sayahNids.includes(mohebNid);
  const shebaHit = !!mohebSheba && sayahShebas.includes(mohebSheba);
  if (mohebNid && mohebSheba) return nidHit && shebaHit;
  return nidHit || shebaHit;
}

function findSayahForMoheb(
  sayahRows: SayahErrorRow[],
  moheb: MohebRow,
  family: "mostamari" | "yarane",
) {
  return sayahRows.find((sayah) => sayahMatchesMoheb(sayah, moheb, family));
}

function sayahFromPreprocess(row: SayahErrorRow) {
  return !!row.fromPreprocess || !!row.missingOrBroken || !!row.resolvedByPreprocess;
}

function matchFa(value: boolean | null | undefined) {
  if (value === true) return "بله";
  if (value === false) return "خیر";
  return "ارسال نشد";
}

function ApproveIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m5 12 4 4L19 6" />
    </svg>
  );
}

function RemoveIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 6h18M8 6V4h8v2m2 0-.8 14H6.8L6 6m4 4v6m4-6v6" />
    </svg>
  );
}

export function MohebReturnStep({
  family,
  trId,
  locked,
  standalone,
  onPrev,
  onNext,
  cancelButton,
  confirmLabel = "ادامه به تایید نهایی",
  confirmBlocked = false,
  deferLiveExclude = false,
  confirmWritesToMain = false,
  requirePartitionRecheck = false,
  havalehSent = false,
  sendBlocked = false,
  onSendHavaleh,
  downloadButton,
  onPaymentRowsChanged,
}: {
  family: "mostamari" | "yarane";
  trId: number | null;
  locked?: boolean;
  /** Inquiry tab: show the Moheb step without wizard navigation. */
  standalone?: boolean;
  onPrev: () => void;
  onNext: () => void;
  cancelButton?: ReactNode;
  confirmLabel?: string;
  confirmBlocked?: boolean;
  /** Wizard confirm excludes saved Moheb rows; do not prompt during save. */
  deferLiveExclude?: boolean;
  /** Yarane confirm writes the draft to the main pay table. */
  confirmWritesToMain?: boolean;
  requirePartitionRecheck?: boolean;
  /** Draft remainder is already in the main pay table. */
  havalehSent?: boolean;
  sendBlocked?: boolean;
  onSendHavaleh?: () => Promise<boolean>;
  downloadButton?: ReactNode;
  onPaymentRowsChanged?: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [rows, setRows] = useState<MohebRow[]>([]);
  const [savedRows, setSavedRows] = useState<MohebRow[]>([]);
  const [sayahRows, setSayahRows] = useState<SayahErrorRow[]>([]);
  const [savedPage, setSavedPage] = useState(1);
  const [page, setPage] = useState(1);
  const [fixedPage, setFixedPage] = useState(1);
  const [stayedPage, setStayedPage] = useState(1);
  const [partSize, setPartSize] = useState(DISKETTE_PART_SIZE);
  const [partNo, setPartNo] = useState(0);
  const [partition, setPartition] = useState<DiskettePartitionState | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [previewed, setPreviewed] = useState(false);
  const [livePending, setLivePending] = useState(0);
  const [canManageReturns, setCanManageReturns] = useState(false);
  const [commentDrafts, setCommentDrafts] = useState<Record<number, string>>({});
  const [savingCommentId, setSavingCommentId] = useState<number | null>(null);
  const [ibnScope, setIbnScope] = useState("all");
  const [nationScope, setNationScope] = useState("all");
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [uploadLabel, setUploadLabel] = useState("");
  const [paySummary, setPaySummary] = useState<MohebPaySummary | null>(null);
  const [writeConfirmOpen, setWriteConfirmOpen] = useState(false);
  const [loadingSaved, setLoadingSaved] = useState(false);
  const [havalehDone, setHavalehDone] = useState(havalehSent);

  useEffect(() => {
    if (havalehSent) setHavalehDone(true);
  }, [havalehSent]);

  useEffect(() => {
    if (!trId) return;
    let cancelled = false;
    setLoadingSaved(true);
    void (async () => {
      try {
        const sayahUrl = family === "mostamari" ? "/api/sayah/mostamari-review" : "/api/sayah/review";
        const [res, sayahRes] = await Promise.all([
          fetch(`/api/wizard/moheb-return?family=${family}&trId=${trId}&summary=0`),
          fetch(sayahUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "load", trId }),
          }),
        ]);
        const data = await res.json().catch(() => ({}));
        const sayahData = await sayahRes.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok || !data.ok) {
          setError(data.message || "خواندن برگشتی‌های ذخیره‌شده ناموفق بود");
          return;
        }
        const saved = Array.isArray(data.rows) ? data.rows : [];
        setSavedRows(saved);
        setCommentDrafts(commentDraftsFor(saved));
        setRows(saved);
        if (sayahRes.ok && sayahData.ok && Array.isArray(sayahData.rows)) {
          setSayahRows(sayahData.rows as SayahErrorRow[]);
        }
        setLivePending(Number(data.livePending || 0));
        setCanManageReturns(!!data.canManageReturns);
        if (data.partition && typeof data.partition === "object") {
          const savedPart = data.partition as DiskettePartitionState;
          setPartition(savedPart);
          if (savedPart.partSize > 0) setPartSize(savedPart.partSize);
        } else if (Number(data.partSizeDefault) > 0) {
          setPartSize(Math.floor(Number(data.partSizeDefault)));
        }
        setMessage(null);
        setLoadingSaved(false);
        const summaryRes = await fetch(
          `/api/wizard/moheb-return?family=${family}&trId=${trId}`,
        );
        const summaryData = await summaryRes.json().catch(() => ({}));
        if (cancelled || !summaryRes.ok || !summaryData.ok) return;
        setPaySummary(
          summaryData.paySummary && typeof summaryData.paySummary === "object"
            ? (summaryData.paySummary as MohebPaySummary)
            : null,
        );
        if (summaryData.livePending != null) {
          setLivePending(Number(summaryData.livePending || 0));
        }
        if (summaryData.partition && typeof summaryData.partition === "object") {
          setPartition(summaryData.partition as DiskettePartitionState);
        }
      } catch {
        if (!cancelled) setError("خواندن برگشتی‌های ذخیره‌شده ناموفق بود");
      } finally {
        if (!cancelled) setLoadingSaved(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [family, trId]);

  const summary = useMemo(() => {
    const source = (savedRows.length ? savedRows : rows).filter((row) => row.matched);
    const byCenter = new Map<
      string,
      { province: string; center: string; sheba: string; contact: string; money: number }
    >();
    for (const row of source) {
      const key = String(row.centerId || row.supplyOrCenter || row.sheba || row.returnId || row.rowNo);
      const prev = byCenter.get(key) || {
        province: String(row.province || "").trim() || "بدون استان",
        center: String(row.supplyOrCenter || "").trim() || "—",
        sheba: String(row.sheba || row.account || "").trim() || "—",
        contact: contactText(row),
        money: 0,
      };
      if (prev.center === "—" && row.supplyOrCenter) prev.center = row.supplyOrCenter;
      if (prev.province === "بدون استان" && row.province) prev.province = row.province;
      if (prev.contact === "—" && contactText(row) !== "—") prev.contact = contactText(row);
      prev.money += Number(row.money) || 0;
      byCenter.set(key, prev);
    }
    const centers = [...byCenter.values()].sort((a, b) => {
      const province = a.province.localeCompare(b.province, "fa");
      return province || a.center.localeCompare(b.center, "fa");
    });
    return {
      centers,
      money: centers.reduce((sum, item) => sum + item.money, 0),
    };
  }, [rows, savedRows]);
  const canPickFiles = Boolean(trId) && !locked && !busy;
  const savedKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const row of savedRows) {
      keys.add(`${row.nid}|${row.sheba || row.account}|${row.errorText}|${row.money ?? ""}`);
    }
    return keys;
  }, [savedRows]);
  const unsavedPreview = previewed && rows.some(
    (row) =>
      !savedKeys.has(`${row.nid}|${row.sheba || row.account}|${row.errorText}|${row.money ?? ""}`),
  );
  const showingSaved = savedRows.length > 0 && !unsavedPreview;
  const mohebRows = showingSaved ? savedRows : rows;
  const mohebTotalPages = Math.max(1, Math.ceil(mohebRows.length / PAGE_SIZE) || 1);
  const mohebSafePage = Math.min(showingSaved ? savedPage : page, mohebTotalPages);
  const mohebPageRows = mohebRows.slice((mohebSafePage - 1) * PAGE_SIZE, mohebSafePage * PAGE_SIZE);
  const fixedSayah = useMemo(
    () => sayahRows.filter((row) => !row.stayedMismatch),
    [sayahRows],
  );
  const stayedSayah = useMemo(
    () => sayahRows.filter((row) => row.stayedMismatch),
    [sayahRows],
  );
  const fixedTotalPages = Math.max(1, Math.ceil(fixedSayah.length / PAGE_SIZE) || 1);
  const fixedSafePage = Math.min(fixedPage, fixedTotalPages);
  const fixedPageRows = fixedSayah.slice((fixedSafePage - 1) * PAGE_SIZE, fixedSafePage * PAGE_SIZE);
  const stayedTotalPages = Math.max(1, Math.ceil(stayedSayah.length / PAGE_SIZE) || 1);
  const stayedSafePage = Math.min(stayedPage, stayedTotalPages);
  const stayedPageRows = stayedSayah.slice((stayedSafePage - 1) * PAGE_SIZE, stayedSafePage * PAGE_SIZE);
  const pendingMoheb = savedRows.filter((row) => !mohebDetermined(row)).length;
  const unresolvedMoney = savedRows
    .filter((row) => !mohebDetermined(row))
    .reduce((sum, row) => sum + (Number(row.money) || 0), 0);
  const mohebReturnMoney = savedRows.reduce((sum, row) => sum + (Number(row.money) || 0), 0);
  const sayahMohebCompare = useMemo(() => {
    const errors = mohebRows.filter((row) => row.matched);
    const prevented = fixedSayah.filter(
      (sayah) => !errors.some((row) => sayahMatchesMoheb(sayah, row, family)),
    ).length;
    const potential = errors.length + prevented;
    const reduction = potential ? Math.round((prevented / potential) * 100) : 0;
    const centers = new Set(
      fixedSayah
        .filter((sayah) => !errors.some((row) => sayahMatchesMoheb(sayah, row, family)))
        .map((sayah) => String(sayah.centerId || sayah.rawNid || sayah.correctedNid || "").trim())
        .filter(Boolean),
    ).size;
    return { moheb: errors.length, prevented, potential, reduction, centers };
  }, [mohebRows, fixedSayah, family]);

  async function excludeLiveReturns() {
    if (!trId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/wizard/moheb-return", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ family, trId, action: "exclude-live" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        throw new Error(data.message || "حذف برگشتی محب از جدول اصلی ناموفق بود");
      }
      setLivePending(Number(data.livePending || 0));
      setMessage(data.message || null);
      if (Array.isArray(data.rows)) {
        setSavedRows(data.rows);
        setCommentDrafts(commentDraftsFor(data.rows));
      }
      await onPaymentRowsChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function decideSavedRow(
    row: MohebRow,
    decision: "approved" | "removed",
  ) {
    if (!trId || !row.returnId || busy || locked) return;
    const prompt =
      decision === "approved"
        ? havalehSent || havalehDone
          ? "این ردیف رفع می‌شود و به جدول اصلی افزوده می‌شود. خطای محب نگه داشته می‌شود. ادامه می‌دهید؟"
          : "این ردیف رفع می‌شود، در پیش‌نویس و دانلود دیسکت می‌آید و با ارسال حواله محب به جدول اصلی نوشته می‌شود. خطای محب نگه داشته می‌شود. ادامه می‌دهید؟"
        : "این ردیف از پرداخت حذف می‌شود و خطای محب در سابقه می‌ماند. ادامه می‌دهید؟";
    if (!window.confirm(prompt)) return;

    const draftNote = (commentDrafts[row.returnId] ?? row.resolveNote ?? "").trim();
    if (draftNote !== (row.resolveNote ?? "").trim()) {
      const savedNote = await saveReturnComment(row);
      if (!savedNote) return;
    }

    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/wizard/moheb-return", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          family,
          trId,
          action: "return-row",
          returnId: row.returnId,
          decision,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        throw new Error(data.message || "ثبت اقدام برگشتی محب ناموفق بود");
      }
      const saved = Array.isArray(data.rows) ? data.rows : [];
      setSavedRows(saved);
      setCommentDrafts(commentDraftsFor(saved));
      setLivePending(Number(data.livePending || 0));
      setMessage(data.message || null);
      await refreshPaySummary();
      await onPaymentRowsChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "ثبت اقدام برگشتی محب ناموفق بود");
    } finally {
      setBusy(false);
    }
  }

  async function refreshPaySummary(): Promise<MohebPaySummary | null> {
    if (!trId) return null;
    try {
      const res = await fetch(`/api/wizard/moheb-return?family=${family}&trId=${trId}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) return null;
      const summary =
        data.paySummary && typeof data.paySummary === "object"
          ? (data.paySummary as MohebPaySummary)
          : null;
      if (summary) setPaySummary(summary);
      if (Array.isArray(data.rows)) {
        setSavedRows(data.rows);
      }
      return summary;
    } catch {
      return null;
    }
  }

  async function saveReturnComment(row: MohebRow) {
    const returnId = row.returnId;
    if (!trId || !returnId || busy || savingCommentId === returnId || locked) return false;
    const resolveNote = (commentDrafts[returnId] ?? row.resolveNote ?? "").trim();
    setSavingCommentId(returnId);
    setError(null);
    try {
      const res = await fetch("/api/reports/moheb-returns", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: returnId,
          transactionId: trId,
          resolveStatus: row.resolveStatus === "resolved" ? "resolved" : "open",
          resolveNote,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        throw new Error(data.message || "ذخیره توضیح برگشتی ناموفق بود");
      }
      setSavedRows((prev) =>
        prev.map((saved) =>
          saved.returnId === returnId
            ? { ...saved, resolveNote, resolveStatus: data.row?.resolveStatus || saved.resolveStatus }
            : saved,
        ),
      );
      setCommentDrafts((prev) => ({ ...prev, [returnId]: resolveNote }));
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "ذخیره توضیح برگشتی ناموفق بود");
      return false;
    } finally {
      setSavingCommentId(null);
    }
  }

  async function upload(picked = files) {
    if (!trId || busy) return;
    if (!picked.length) {
      setError("ابتدا فایل‌های خطای محب را انتخاب کنید");
      return;
    }
    setBusy(true);
    setError(null);
    setUploadPct(6);
    setUploadLabel("در حال بارگذاری فایل");
    setMessage("در حال تطبیق فایل محب و ذخیره برگشتی‌ها…");
    try {
      const body = new FormData();
      body.set("family", family);
      body.set("trId", String(trId));
      for (const file of picked) body.append("files", file);
      body.set("partSize", String(partSize || 0));
      body.set("partNo", String(partSize > 0 ? partNo || 0 : 0));
      body.set("ibn", ibnScope);
      body.set("nation", nationScope);
      body.set("save", "1");
      const res = await postMohebForm(body, (pct, label) => {
        setUploadPct(pct);
        setUploadLabel(pct >= 92 ? "در حال ذخیره برگشتی‌ها" : label);
      });
      const data = res.data;
      if (!res.ok || !data.ok) {
        throw new Error(String(data.message || "بارگذاری فایل محب ناموفق بود"));
      }
      setRows(Array.isArray(data.rows) ? (data.rows as MohebRow[]) : []);
      if (data.partition && typeof data.partition === "object") {
        setPartition(data.partition as DiskettePartitionState);
      }
      setMessage(typeof data.message === "string" ? data.message : null);
      setPreviewed(true);
      setPage(1);
      const savedRes = await fetch(
        `/api/wizard/moheb-return?family=${family}&trId=${trId}`,
      );
      const savedData = await savedRes.json().catch(() => ({}));
      if (savedRes.ok && savedData.ok) {
        const saved = Array.isArray(savedData.rows) ? savedData.rows : [];
        setSavedRows(saved);
        setCommentDrafts(commentDraftsFor(saved));
        setSavedPage(1);
        if (savedData.paySummary && typeof savedData.paySummary === "object") {
          setPaySummary(savedData.paySummary as MohebPaySummary);
        }
        if (savedData.partition && typeof savedData.partition === "object") {
          setPartition(savedData.partition as DiskettePartitionState);
        }
        const pending = Number(savedData.livePending || data.livePending || 0);
        setLivePending(pending);
        if (
          !deferLiveExclude &&
          pending > 0 &&
          window.confirm(
            `این تراکنش از قبل در جدول اصلی نوشته شده است.\n\n${pending.toLocaleString("fa-IR")} ردیف برگشتی محب هنوز در جدول اصلی است.\nآیا این برگشتی‌ها از ردیف‌های تاییدشده حذف شوند؟`,
          )
        ) {
          await excludeLiveReturns();
        }
      }
      await onPaymentRowsChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setMessage(null);
      setPreviewed(false);
    } finally {
      setBusy(false);
      setUploadPct(null);
      setUploadLabel("");
    }
  }

  async function requestConfirm() {
    if (onSendHavaleh && !havalehDone && !havalehSent) {
      setError("ابتدا ارسال حواله محب را بزنید");
      return;
    }
    onNext();
  }

  async function sendMohebHavaleh() {
    if (!onSendHavaleh) return;
    if (requirePartitionRecheck && partition?.recheckPending) {
      setError("پارتیشن‌های خطادار محب باید دوباره دانلود و بدون خطا به محب برگردند");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const summary = await refreshPaySummary();
      const left = summary ? summary.unresolvedCount : pendingMoheb;
      if (left > 0) {
        setError(`${faNum(left)} خطای محب هنوز تعیین نشده است. همه را تایید یا حذف کنید`);
        return;
      }
      const ok = await onSendHavaleh();
      if (!ok) return;
      setHavalehDone(true);
      setMessage("حواله بانکی در محب زده شد");
      await onPaymentRowsChanged?.();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel p-5 space-y-4">
      <h2 className="font-[family-name:var(--font-display)] text-2xl">سامانه محب</h2>
      <div className="rounded-xl border border-[var(--line)] p-3 space-y-2">
        <h3 className="text-sm font-semibold">راهنمای کار در این مرحله</h3>
        <ol className="list-decimal pr-5 text-sm text-[var(--ink-soft)] leading-7 space-y-1">
          <li>پیش از محب، پیش‌پردازش و تطبیق سیاح را انجام دهید و خطاهای سیاح را تا حد ممکن رفع کنید. اگر این مرحله را رد کنید، همان خطاها ممکن است دوباره در برگشتی محب دیده شوند.</li>
          <li>دیسکت محب را با اندازه پارتیشن پیش‌فرض دانلود کنید. این عدد در دانلود قابل تغییر نیست و فقط ادمین می‌تواند پیش‌فرض را عوض کند. محب حداکثر ۲۰٬۰۰۰ ردیف می‌پذیرد و اندازهٔ همین دانلود ذخیره می‌شود.</li>
          <li>فایل خطای هر پارتیشن را با «انتخاب فایل‌های محب» بارگذاری کنید. با شماره سطر و شبا، پارتیشن ردشده پیدا می‌شود.</li>
          <li>خطاها از همان پارتیشن کنار گذاشته می‌شوند. پارتیشن‌های خطادار را دوباره دانلود کنید و به محب بفرستید. اگر محب خطایی برنگرداند، می‌توانید ادامه دهید.</li>
          <li>کارت «کاهش خطا با کمک سیاح» را ببینید: مغایرت‌های رفع‌شده سیاح اگر رفع نمی‌شد ممکن بود در برگشتی محب بیاید. درصد، سهم همین موارد از کل خطاهای احتمالی محب است.</li>
          <li>جدول «برگشتی‌های محب» را بررسی کنید. ستون شرح سیاح نشان می‌دهد همین ردیف قبلا در مغایرت سیاح بوده یا نه. جدول‌های بعدی مغایرت رفع‌شده و مغایرت مانده سیاح را جدا نشان می‌دهند.</li>
          <li>برای هر ردیف خطای محب دو اقدام هست: تایید یعنی ردیف رفع شده، در پیش‌نویس و دانلود دیسکت می‌آید و بعد به جدول اصلی نوشته می‌شود؛ حذف یعنی از پرداخت کنار می‌رود. در هر دو حالت خطای محب می‌ماند و وضعیت نشان می‌دهد ردیف به جدول اصلی رفته یا از پرداخت حذف شده است.</li>
          <li>فایل تکراری یا نامربوط آپلود نمی‌شود.</li>
          <li>اگر تراکنش قبلا در جدول اصلی نوشته شده و خطای محب هنوز در پرداخت است، «حذف خطاهای محب از دیسکت بانک تا بعدا علت دقیق مشخص شود!» را بزنید.</li>
          <li>پس از تعیین همه خطاها، «ارسال حواله محب» ردیف‌های رفع‌شده و بقیه پیش‌نویس را در جدول اصلی می‌نویسد و ردیف‌های حذف‌شده را نمی‌نویسد.</li>
          <li>ذی‌حساب ردیف‌های کنارگذاشته و مانده را می‌بیند و تایید می‌کند. بعد از آن نامه دیسکت ساخته می‌شود.</li>
        </ol>
        {family === "mostamari" && !standalone ? (
          <p className="text-xs text-[var(--ink-soft)] leading-6">
            اگر فایل پارت‌بندی شده باشد، پارت ۱ ردیف ۱ تا اندازه پارت است و پارت بعد از ردیف بعدی شروع می‌شود.
          </p>
        ) : null}
      </div>
      {loadingSaved ? (
        <div className="flex items-center gap-2 text-sm text-[var(--ink-soft)]">
          <LoadingSpinner size="sm" inline />
          در حال خواندن برگشتی‌های ذخیره‌شده…
        </div>
      ) : null}
      <div className="rounded-xl border border-[var(--line)] p-3 space-y-2 text-sm">
        <div className="font-semibold">پارتیشن دانلود دیسکت</div>
        {partition ? (
          <p className="text-xs text-[var(--ink-soft)] leading-6">
            اندازه پارتیشن این دانلود {faNum(partition.partSize)} ردیف است و {faNum(partition.partCount)} پارتیشن ساخته شد.
            {partition.rejectedParts.length
              ? ` محب پارتیشن ${partition.rejectedParts.map((part) => faNum(part)).join("، ")} را رد کرده است.`
              : " هنوز پارتیشن ردشده‌ای ثبت نشده است."}
          </p>
        ) : (
          <p className="text-xs text-[var(--ink-soft)] leading-6">
            اندازه پارتیشن پیش‌فرض {faNum(partSize || DISKETTE_PART_SIZE)} است و فقط ادمین آن را تغییر می‌دهد. پس از دانلود دیسکت، همین اندازه برای تطبیق فایل خطای محب ذخیره می‌شود.
          </p>
        )}
        {partition?.rejectedParts.length ? (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-ghost text-sm"
              disabled={busy || !trId}
              onClick={() => {
                if (!trId || !partition) return;
                void import("@/lib/browser-download").then(({ downloadUrlAsFile }) =>
                  downloadUrlAsFile(
                    `/api/wizard/${family}/export?trId=${trId}&format=moheb-xlsx&ibn=${encodeURIComponent(partition.ibnScope || "all")}&nation=${encodeURIComponent(partition.nationScope || "all")}&retryParts=${partition.rejectedParts.join(",")}`,
                    `${family}-moheb-${trId}-retry.zip`,
                  ).then(async () => {
                    const res = await fetch(`/api/wizard/moheb-return?family=${family}&trId=${trId}&summary=0`);
                    const data = await res.json().catch(() => ({}));
                    if (res.ok && data.ok && data.partition) setPartition(data.partition as DiskettePartitionState);
                  }),
                );
              }}
            >
              دانلود پارتیشن‌های خطادار بدون خطاها
            </button>
            <button
              type="button"
              className="btn btn-ghost text-sm"
              disabled={busy || !partition.redownloaded}
              onClick={() => {
                if (!trId) return;
                void fetch("/api/wizard/moheb-return", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ family, trId, action: "moheb-recheck-clear" }),
                })
                  .then((res) => res.json().catch(() => ({})))
                  .then((data) => {
                    if (!data.ok) {
                      setError(data.message || "ثبت نتیجه محب ناموفق بود");
                      return;
                    }
                    if (data.partition) setPartition(data.partition as DiskettePartitionState);
                    setMessage("محب برای پارتیشن‌های دوباره ارسال‌شده خطایی برنگرداند");
                  });
              }}
            >
              محب برای این پارتیشن‌ها خطایی برنگرداند
            </button>
          </div>
        ) : null}
      </div>
      {standalone || family === "yarane" ? null : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="text-xs space-y-1">
              <span className="text-[var(--ink-soft)]">اندازه هر پارت</span>
              <input
                type="number"
                min={0}
                className="w-full rounded-lg border border-[var(--line)] bg-transparent px-3 py-2 text-sm"
                value={partSize}
                readOnly
                disabled
              />
            </label>
            <label className="text-xs space-y-1">
              <span className="text-[var(--ink-soft)]">پارت فایل خطا (۰ یعنی شماره سطر سراسری)</span>
              <input
                type="number"
                min={0}
                className="w-full rounded-lg border border-[var(--line)] bg-transparent px-3 py-2 text-sm"
                value={partNo}
                disabled={busy || locked || partSize <= 0}
                onChange={(e) => setPartNo(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
              />
            </label>
            <label className="text-xs space-y-1">
              <span className="text-[var(--ink-soft)]">محدوده شبا دیسکت</span>
              <select
                className="w-full rounded-lg border border-[var(--line)] bg-transparent px-3 py-2 text-sm"
                value={ibnScope}
                disabled={busy || locked}
                onChange={(e) => setIbnScope(e.target.value)}
              >
                <option value="all">همه</option>
                <option value="with-ibn">با شبا</option>
                <option value="without-ibn">بدون شبا</option>
              </select>
            </label>
            <label className="text-xs space-y-1">
              <span className="text-[var(--ink-soft)]">ملیت دیسکت</span>
              <select
                className="w-full rounded-lg border border-[var(--line)] bg-transparent px-3 py-2 text-sm"
                value={nationScope}
                disabled={busy || locked}
                onChange={(e) => setNationScope(e.target.value)}
              >
                <option value="all">همه</option>
                <option value="iranian">ایرانی</option>
                <option value="non-iranian">غیر ایرانی</option>
              </select>
            </label>
          </div>
          {partSize > 0 ? (
            <p className="text-[11px] text-[var(--ink-soft)]">
              {partNo >= 1
                ? `پارت ${faNum(partNo)}: ردیف دیسکت ${faNum((partNo - 1) * partSize + 1)} تا ${faNum(partNo * partSize)}`
                : `شماره سطر فایل همان ردیف دیسکت است. پارت ۱ ردیف ۱ تا ${faNum(partSize)}، پارت ۲ ردیف ${faNum(partSize + 1)} تا ${faNum(partSize * 2)}.`}
            </p>
          ) : (
            <p className="text-[11px] text-[var(--ink-soft)]">
              اندازه پارت ۰ یعنی فایل یکجا بوده و شماره سطر همان ردیف دیسکت است.
            </p>
          )}
        </>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {standalone ? null : (
        <button
          type="button"
          className="btn btn-ghost"
          disabled={locked || busy}
          onClick={onPrev}
        >
          قبلی
        </button>
        )}
        <label className={`btn btn-ghost text-sm ${canPickFiles ? "cursor-pointer" : "pointer-events-none opacity-60"}`}>
          انتخاب فایل‌های محب
          <input
            type="file"
            accept=".xlsx,.xls,.csv"
            multiple
            className="hidden"
            disabled={!canPickFiles}
            onChange={(e) => {
              const picked = Array.from(e.target.files || []);
              setFiles(picked);
              setPreviewed(false);
              e.target.value = "";
              if (picked.length) void upload(picked);
            }}
          />
        </label>
        {downloadButton}
        {standalone || !onSendHavaleh ? null : (
        <button
          type="button"
          className="btn btn-primary"
          disabled={
            locked ||
            busy ||
            sendBlocked ||
            havalehDone ||
            havalehSent ||
            unsavedPreview ||
            pendingMoheb > 0 ||
            (requirePartitionRecheck && !!partition?.recheckPending)
          }
          title={
            havalehDone || havalehSent
              ? "حواله بانکی در محب زده شد"
              : unsavedPreview
                ? "ذخیره برگشتی‌های محب هنوز تمام نشده است"
                : requirePartitionRecheck && partition?.recheckPending
                  ? "پارتیشن‌های خطادار باید دوباره به محب بروند"
                  : pendingMoheb > 0
                    ? "همه خطاهای محب باید تایید یا حذف شوند"
                    : undefined
          }
          onClick={() => void sendMohebHavaleh()}
        >
          ارسال حواله محب
        </button>
        )}
        {standalone ? null : (
        <button
          type="button"
          className="btn btn-ghost"
          disabled={
            locked ||
            busy ||
            confirmBlocked ||
            (!!onSendHavaleh && !havalehDone && !havalehSent) ||
            (!onSendHavaleh && (unsavedPreview || pendingMoheb > 0 || (requirePartitionRecheck && !!partition?.recheckPending)))
          }
          title={
            onSendHavaleh && !havalehDone && !havalehSent
              ? "ابتدا ارسال حواله محب را بزنید"
              : unsavedPreview
                ? "ذخیره برگشتی‌های محب هنوز تمام نشده است"
                : requirePartitionRecheck && partition?.recheckPending
                  ? "پارتیشن‌های خطادار باید دوباره به محب بروند"
                : pendingMoheb > 0
                  ? "همه خطاهای محب باید تایید یا حذف شوند"
                  : undefined
          }
          onClick={() => void requestConfirm()}
        >
          {confirmLabel}
        </button>
        )}
        {havalehDone || havalehSent ? (
          <p className="text-sm text-[var(--brand)]">حواله بانکی در محب زده شد</p>
        ) : null}
        {livePending > 0 ? (
        <button
          type="button"
          className="btn btn-primary text-sm"
          disabled={busy || !trId}
          onClick={() => {
            if (
              window.confirm(
                `آیا ${livePending.toLocaleString("fa-IR")} ردیف برگشتی محب از جدول اصلی حذف شود؟`,
              )
            ) {
              void excludeLiveReturns();
            }
          }}
        >
          حذف خطاهای محب از دیسکت بانک تا بعدا علت دقیق مشخص شود!
        </button>
        ) : null}
        {cancelButton ? <span className="btn-step-end inline-flex">{cancelButton}</span> : null}
      </div>
      {files.length ? (
        <div className="rounded-xl border border-[var(--line)] px-3 py-2">
          <p className="text-sm font-semibold">
            {files.length.toLocaleString("fa-IR")} فایل بارگذاری‌شده
          </p>
          <ul className="mt-1 space-y-1 text-sm text-[var(--ink-soft)]">
            {files.map((file) => (
              <li key={`${file.name}-${file.size}-${file.lastModified}`}>{file.name}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {uploadPct != null ? (
        <div className="space-y-2 rounded-xl border border-[var(--line)] bg-[var(--paper)] px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>{uploadLabel || "در حال بارگذاری فایل"}</span>
            <span className="font-mono text-xs text-[var(--ink-soft)]" dir="ltr">
              {faNum(Math.round(uploadPct))}٪
            </span>
          </div>
          <div
            className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--line)]"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(uploadPct)}
          >
            <div
              className="h-full rounded-full bg-[var(--brand)] transition-[width] duration-300 ease-out"
              style={{ width: `${Math.min(100, Math.max(0, uploadPct))}%` }}
            />
          </div>
          <p className="text-[11px] text-[var(--ink-soft)]">
            لطفاً صبر کنید — تطبیق فایل بزرگ ممکن است کمی طول بکشد.
          </p>
        </div>
      ) : null}
      {savedRows.length || paySummary ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-xl border border-[var(--line)] p-3">
            <div className="text-xs text-[var(--ink-soft)]">ردیف قابل پرداخت</div>
            <div className="font-semibold mt-1">{paySummary ? faNum(paySummary.payableRows) : "…"}</div>
          </div>
          <div className="rounded-xl border border-[var(--line)] p-3">
            <div className="text-xs text-[var(--ink-soft)]">مبلغ قابل پرداخت</div>
            <div className="font-semibold mt-1">{paySummary ? faNum(paySummary.payableMoney) : "…"}</div>
          </div>
          <div className="rounded-xl border border-[var(--line)] p-3">
            <div className="text-xs text-[var(--ink-soft)]">برگشتی محب</div>
            <div className="font-semibold mt-1">{faNum(savedRows.length)}</div>
          </div>
          <div className="rounded-xl border border-[var(--line)] p-3">
            <div className="text-xs text-[var(--ink-soft)]">مبلغ برگشتی محب</div>
            <div className="font-semibold mt-1">{faNum(mohebReturnMoney)}</div>
          </div>
          <div className="rounded-xl border border-[var(--line)] p-3">
            <div className="text-xs text-[var(--ink-soft)]">برگشتی تعیین‌نشده</div>
            <div className="font-semibold mt-1">{faNum(pendingMoheb)}</div>
          </div>
          <div className="rounded-xl border border-[var(--line)] p-3">
            <div className="text-xs text-[var(--ink-soft)]">مبلغ برگشتی تعیین‌نشده</div>
            <div className="font-semibold mt-1">{faNum(paySummary?.unresolvedMoney ?? unresolvedMoney)}</div>
          </div>
          {savedRows.some((row) => row.matched) || fixedSayah.length ? (
            <div className="rounded-xl border border-[var(--line)] p-3">
              <div className="text-xs text-[var(--ink-soft)]">کاهش خطا با کمک سیاح</div>
              <div className="font-semibold mt-1">{faNum(paySummary?.sayahReduction ?? sayahMohebCompare.reduction)}٪</div>
              <div className="text-[11px] text-[var(--ink-soft)] mt-1">
                مراکز متمایز: {faNum(paySummary?.sayahFixedCenters ?? sayahMohebCompare.centers)}
              </div>
              <div className="text-[11px] text-[var(--ink-soft)] mt-1">
                {faNum(paySummary?.sayahPrevented ?? sayahMohebCompare.prevented)} مغایرت سیاح رفع‌شده در برگشتی محب نیامد. اگر رفع نمی‌شد، {faNum(paySummary?.sayahPotential ?? sayahMohebCompare.potential)} مورد ممکن بود برگردد.
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
      {error ? <p className="text-sm text-[var(--bad)]">{error}</p> : null}
      {message ? <p className="text-sm text-[var(--brand)]">{message}</p> : null}
      {family === "yarane" && (savedRows.length || rows.length) && summary.centers.length ? (
        <div className="rounded-xl border border-[var(--line)] p-3">
          <div className="text-xs text-[var(--ink-soft)] mb-2">جمع استان</div>
          <div className="requests-table moheb-grid w-full border border-[var(--line)] rounded-xl overflow-x-auto">
            <table className="data text-xs">
              <thead>
                <tr>
                  <th>استان</th>
                  <th>نام مرکز</th>
                  <th>شبا</th>
                  <th>تماس</th>
                  <th>مبلغ</th>
                </tr>
              </thead>
              <tbody>
                {summary.centers.map((item) => (
                  <tr key={`${item.province}-${item.center}-${item.sheba}`}>
                    <td>{item.province}</td>
                    <td>{item.center}</td>
                    <td dir="ltr">{item.sheba}</td>
                    <td>{item.contact}</td>
                    <td>{faNum(item.money)}</td>
                  </tr>
                ))}
                <tr>
                  <td>جمع</td>
                  <td>{faNum(summary.centers.length)} مرکز</td>
                  <td></td>
                  <td></td>
                  <td>{faNum(summary.money)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">
            برگشتی‌های محب
            {trId ? ` #${trId.toLocaleString("fa-IR")}` : ""}
          </h3>
        </div>
        <p className="text-xs text-[var(--ink-soft)] leading-6">
          همه برگشتی‌های محب این تراکنش اینجا است. ستون شرح سیاح نشان می‌دهد همین ردیف در مغایرت سیاح هم پیدا شده یا نه.
          تایید یعنی ردیف رفع شده و به جدول اصلی می‌رود. حذف یعنی از پرداخت کنار می‌رود. خطای محب در هر دو حالت می‌ماند و ستون وضعیت نتیجه را نشان می‌دهد.
        </p>
        <div className="requests-table moheb-grid w-full border border-[var(--line)] rounded-xl overflow-x-auto">
          <table className="data text-xs">
            <thead>
              <tr>
                <th>اقدام</th>
                <th>ردیف</th>
                <th>شبا / حساب</th>
                <th>مبلغ</th>
                <th className="moheb-error">شرح محب</th>
                <th className="moheb-note">علت واقعی / یادداشت</th>
                <th>پارتیشن</th>
                <th>نام</th>
                <th>نام خانوادگی</th>
                <th>کد ملی</th>
                <th>محل / مرکز</th>
                {family === "yarane" ? <th>استان</th> : null}
                {family === "yarane" ? <th>تماس</th> : null}
                {family === "yarane" ? <th>مرحله قبل</th> : null}
                <th>شرح سیاح</th>
                <th>برچسب</th>
                <th>وضعیت</th>
              </tr>
            </thead>
            <tbody>
              {mohebPageRows.map((r) => {
                const sayah = findSayahForMoheb(sayahRows, r, family);
                return (
                  <tr key={`moheb-${r.returnId || `${r.rowNo}-${r.nid}-${r.sheba}`}`}>
                    <td>
                      {showingSaved && r.returnId && canManageReturns ? (
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--line)] bg-[#e8f6f4] text-[var(--brand)] hover:bg-[#d9efeb] disabled:cursor-not-allowed disabled:opacity-40"
                            disabled={busy || locked || r.decisionStatus === "approved"}
                            title={
                              r.decisionStatus === "approved"
                                ? "این ردیف رفع شده و برای جدول اصلی تایید شده است"
                                : "تایید و افزودن به نوشتن جدول اصلی"
                            }
                            aria-label={`تایید برگشتی ردیف ${r.rowNo}`}
                            onClick={() => void decideSavedRow(r, "approved")}
                          >
                            <ApproveIcon />
                          </button>
                          <button
                            type="button"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--line)] text-[var(--bad)] hover:bg-[var(--surface-2)] disabled:cursor-not-allowed disabled:opacity-40"
                            disabled={busy || locked || r.decisionStatus === "removed"}
                            title={
                              r.decisionStatus === "removed"
                                ? "این ردیف از پرداخت حذف شده است"
                                : "حذف از نوشتن جدول اصلی"
                            }
                            aria-label={`حذف برگشتی ردیف ${r.rowNo} از پرداخت`}
                            onClick={() => void decideSavedRow(r, "removed")}
                          >
                            <RemoveIcon />
                          </button>
                        </div>
                      ) : r.decisionStatus === "approved" || r.decisionStatus === "removed" ? (
                        mohebStatusLabel(r, !!(havalehSent || havalehDone))
                      ) : (
                        "—"
                      )}
                    </td>
                    <td>{faNum(r.rowNo)}</td>
                    <td dir="ltr">{r.sheba || r.account || "—"}</td>
                    <td dir="ltr">{r.money == null ? "—" : faNum(r.money)}</td>
                    <td className="moheb-error">{r.errorText || "—"}</td>
                    <td className="moheb-note">
                      {showingSaved && r.returnId ? (
                        <input
                          aria-label={`علت واقعی برگشتی ردیف ${r.rowNo}`}
                          className="w-full min-w-[12rem] rounded-lg border border-[var(--line)] bg-transparent px-2 py-1.5 text-xs"
                          maxLength={400}
                          value={commentDrafts[r.returnId] ?? r.resolveNote ?? ""}
                          disabled={!canManageReturns || busy || locked || savingCommentId === r.returnId}
                          placeholder="علت واقعی برگشتی"
                          onChange={(e) => {
                            const returnId = r.returnId;
                            if (!returnId) return;
                            setCommentDrafts((prev) => ({
                              ...prev,
                              [returnId]: e.target.value,
                            }));
                          }}
                          onBlur={() => {
                            const draft = (commentDrafts[r.returnId!] ?? r.resolveNote ?? "").trim();
                            if (draft !== (r.resolveNote ?? "").trim()) void saveReturnComment(r);
                          }}
                        />
                      ) : (
                        r.resolveNote || "—"
                      )}
                    </td>
                    <td>{r.partNo ? faNum(r.partNo) : "—"}</td>
                    <td>{r.firstName || "—"}</td>
                    <td>{r.lastName || "—"}</td>
                    <td dir="ltr">{r.nid || "—"}</td>
                    <td>{r.supplyOrCenter || "—"}</td>
                    {family === "yarane" ? <td>{r.province || "—"}</td> : null}
                    {family === "yarane" ? <td>{contactText(r)}</td> : null}
                    {family === "yarane" ? <td>{r.reviewStep || "—"}</td> : null}
                    <td>{sayah ? sayah.reason || sayah.label || "مغایرت سیاح" : "—"}</td>
                    <td>{r.label || "—"}</td>
                    <td>
                      {!showingSaved
                        ? "پیش‌نمایش"
                        : mohebDetermined(r)
                          ? mohebStatusLabel(r, !!(havalehSent || havalehDone))
                          : "تعیین نشده"}
                    </td>
                  </tr>
                );
              })}
              {!mohebPageRows.length ? (
                <tr>
                  <td colSpan={family === "yarane" ? 17 : 14}>
                    {previewed ? "برگشتی محب برای این تراکنش نیست" : "پس از بارگذاری فایل خطا، برگشتی‌های محب اینجا می‌آیند"}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        {mohebRows.length ? (
          <TablePager
            page={mohebSafePage}
            totalPages={mohebTotalPages}
            total={mohebRows.length}
            onPageChange={showingSaved ? setSavedPage : setPage}
          />
        ) : null}
      </div>

      {livePending > 0 ? (
        <p className="text-sm text-[var(--ink-soft)]">
          {livePending.toLocaleString("fa-IR")} ردیف برگشتی محب هنوز در جدول اصلی این تراکنش تاییدشده است.
        </p>
      ) : null}

      <div className="space-y-2">
        <h3 className="text-sm font-semibold">مغایرت سیاح رفع‌شده</h3>
        <p className="text-xs text-[var(--ink-soft)] leading-6">
          این مغایرت‌های سیاح در پیش‌پردازش یا تطبیق سیاح رفع شد و نسخه اصلاح‌شده در دانلود دیسکت استفاده شد.
          اگر رفع نمی‌شد، ممکن بود همین موارد در برگشتی محب بیاید.
        </p>
        <SayahReviewTable
          rows={fixedPageRows}
          empty="مغایرت رفع‌شده سیاح برای این تراکنش نیست"
        />
        {fixedSayah.length ? (
          <TablePager
            page={fixedSafePage}
            totalPages={fixedTotalPages}
            total={fixedSayah.length}
            onPageChange={setFixedPage}
          />
        ) : null}
      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-semibold">مغایرت مانده سیاح</h3>
        <p className="text-xs text-[var(--ink-soft)] leading-6">
          این مغایرت‌های سیاح با پیش‌پردازش هم رفع نشد و همچنان مانده است.
        </p>
        <SayahReviewTable
          rows={stayedPageRows}
          empty="مغایرت مانده سیاح برای این تراکنش نیست"
        />
        {stayedSayah.length ? (
          <TablePager
            page={stayedSafePage}
            totalPages={stayedTotalPages}
            total={stayedSayah.length}
            onPageChange={setStayedPage}
          />
        ) : null}
      </div>
      {writeConfirmOpen ? (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="moheb-write-confirm-title"
          onClick={() => !busy && setWriteConfirmOpen(false)}
        >
          <div
            className="panel w-full max-w-lg p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3
              id="moheb-write-confirm-title"
              className="font-[family-name:var(--font-display)] text-xl"
            >
              برگشتی‌های تعیین‌نشده محب
            </h3>
            <p className="text-sm leading-7">
              {faNum(paySummary?.unresolvedCount ?? pendingMoheb)} برگشتی محب تعیین نشده باقی مانده است.
              این ردیف‌ها می‌مانند و از پرداخت کنار گذاشته می‌شوند. برای رفع مشکل باید وضعیت هر کدام را تعیین کنید.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-[var(--line)] p-3">
                <div className="text-xs text-[var(--ink-soft)]">مبلغ برگشتی تعیین‌نشده</div>
                <div className="font-semibold mt-1">
                  {faNum(paySummary?.unresolvedMoney ?? unresolvedMoney)}
                </div>
              </div>
              <div className="rounded-xl border border-[var(--line)] p-3">
                <div className="text-xs text-[var(--ink-soft)]">ردیف کنارگذاشته‌شده</div>
                <div className="font-semibold mt-1">{faNum(paySummary?.excludedRows ?? 0)}</div>
              </div>
              <div className="rounded-xl border border-[var(--line)] p-3">
                <div className="text-xs text-[var(--ink-soft)]">ردیف قابل پرداخت</div>
                <div className="font-semibold mt-1">{faNum(paySummary?.payableRows ?? 0)}</div>
              </div>
              <div className="rounded-xl border border-[var(--line)] p-3">
                <div className="text-xs text-[var(--ink-soft)]">مبلغ قابل پرداخت</div>
                <div className="font-semibold mt-1">{faNum(paySummary?.payableMoney ?? 0)}</div>
              </div>
            </div>
            <p className="text-sm text-[var(--ink-soft)] leading-7">
              پس از کنار گذاشتن خطاهای تعیین‌نشده محب، {faNum(paySummary?.payableRows ?? 0)} ردیف
              به مبلغ {faNum(paySummary?.payableMoney ?? 0)} پرداخت می‌شود.
            </p>
            <div className="flex flex-wrap gap-2 justify-end">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setWriteConfirmOpen(false)}
              >
                انصراف
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setWriteConfirmOpen(false);
                  onNext();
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

function SayahReviewTable({
  rows,
  empty,
}: {
  rows: SayahErrorRow[];
  empty: string;
}) {
  return (
    <div className="requests-table moheb-grid w-full border border-[var(--line)] rounded-xl overflow-x-auto">
      <table className="data text-xs">
        <thead>
          <tr>
            <th>مرکز</th>
            <th>منبع</th>
            <th>برچسب</th>
            <th>شناسه خام</th>
            <th>شناسه اصلاح</th>
            <th>تطبیق خام</th>
            <th>تطبیق اصلاح</th>
            <th>شبای دانلود</th>
            <th>علت</th>
            <th>راه‌حل</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={`${row.centerId}-${index}`}>
              <td>{`${row.centerId} · ${row.title}`.trim()}</td>
              <td>{sayahFromPreprocess(row) ? "پیش‌پردازش" : "سیاح"}</td>
              <td>{row.label || "—"}</td>
              <td dir="ltr">{row.rawNid || "—"}</td>
              <td dir="ltr">{row.correctedNid || "—"}</td>
              <td>{matchFa(row.rawMatched)}</td>
              <td>{matchFa(row.correctedMatched)}</td>
              <td dir="ltr">{row.downloadSheba || row.correctedSheba || row.rawSheba || "—"}</td>
              <td>{row.reason || "—"}</td>
              <td>{row.solution || row.sayahMessage || "—"}</td>
            </tr>
          ))}
          {!rows.length ? (
            <tr>
              <td colSpan={10}>{empty}</td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}
