"use client";

import { useEffect, useState } from "react";
import { DiskettePartitionDialog } from "@/components/DiskettePartitionDialog";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { downloadUrlAsFile } from "@/lib/browser-download";
import {
  MOSTAMARI_EXPORT_FORMATS,
  suggestMostamariExport,
  type MostamariExportFormat,
} from "@/lib/mostamari/export-formats";

type Props = {
  open: boolean;
  trId: number;
  /** Optional known row count for armaghan size hint */
  payedRowsHint?: number;
  /** Catalog id (mst-base, …) — enables Mst_131500 presentation actions */
  typeId?: string | null;
  /** PayedTransaction.Ky when typeId is unknown (approved list) */
  kyCode?: string | null;
  canDownload: boolean;
  onClose: () => void;
  onMessage?: (message: string | null) => void;
  onError?: (message: string | null) => void;
};

/** Mst_131500 · مستمری سازمان — presentation hooks for محب / هدفمندی */
function isMst131500(typeId?: string | null, kyCode?: string | null) {
  if (typeId === "mst-base") return true;
  const ky = String(kyCode || "").trim().toLowerCase();
  return ky === "mst_131500";
}

/**
 * Shared diskette download prompt (format + partition)
 * used by the mostamari stepper and the approved-transactions list.
 * Downloads always include every nationality and every sheba scope.
 */
export function MostamariDisketteDownloadDialog(props: Props) {
  const {
    open,
    trId,
    payedRowsHint = 0,
    typeId = null,
    kyCode = null,
    canDownload,
    onClose,
    onMessage,
    onError,
  } = props;

  const showOrgExtras = isMst131500(typeId, kyCode);

  const [format, setFormat] = useState<MostamariExportFormat | "armaghan-txt">(
    "moheb-xlsx",
  );
  const [partSize, setPartSize] = useState(19500);
  const [est, setEst] = useState<{ rows: number; sizeFa: string } | null>(null);
  const [estBusy, setEstBusy] = useState(false);
  const [partitionOpen, setPartitionOpen] = useState(false);
  const [mohebBusy, setMohebBusy] = useState(false);
  const [mohebApproved, setMohebApproved] = useState(false);
  const [hadafBusy, setHadafBusy] = useState(false);
  const [hadafOk, setHadafOk] = useState(false);
  const [localBanner, setLocalBanner] = useState<string | null>(null);
  const [downloadBusy, setDownloadBusy] = useState(false);

  async function refreshEstimate(
    formatOverride?: MostamariExportFormat | "armaghan-txt",
  ) {
    if (!trId) return;
    const kind = formatOverride ?? format;
    setEstBusy(true);
    try {
      const res = await fetch(
        kind === "armaghan-txt"
          ? `/api/wizard/mostamari/bank-export?trId=${trId}&ibn=all&estimate=1`
          : `/api/wizard/mostamari/export?trId=${trId}&format=${encodeURIComponent(kind)}&ibn=all&nation=all&estimate=1`,
      );
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        setEst({
          rows: Number(data.rows || 0),
          sizeFa: String(data.estSizeFa || "—"),
        });
      }
    } catch {
      /* keep previous */
    } finally {
      setEstBusy(false);
    }
  }

  useEffect(() => {
    if (!open || !trId) return;
    setPartitionOpen(false);
    setMohebBusy(false);
    setMohebApproved(false);
    setHadafBusy(false);
    setHadafOk(false);
    setLocalBanner(null);
    setDownloadBusy(false);
    void refreshEstimate();
    void fetch("/api/settings/moheb-part-size")
      .then((res) => res.json().catch(() => ({})))
      .then((data) => {
        const size = Math.floor(Number(data?.partSize) || 0);
        if (size > 0) setPartSize(size);
      })
      .catch(() => {
        /* keep default */
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refresh when dialog opens / trId changes
  }, [open, trId]);

  async function runMohebValidation() {
    if (!trId || mohebBusy || hadafBusy) return;
    setMohebBusy(true);
    setLocalBanner(null);
    onError?.(null);
    try {
      const res = await fetch("/api/wizard/mostamari/moheb-validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ trId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        throw new Error(data.message || "اعتبارسنجی محب ناموفق بود");
      }
      const msg =
        String(data.message || "").trim() ||
        "این دیسکت توسط سامانه محب تایید شده است.";
      setMohebApproved(true);
      setLocalBanner(msg);
      onMessage?.(msg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setMohebApproved(false);
      setLocalBanner(null);
      onError?.(msg);
    } finally {
      setMohebBusy(false);
    }
  }

  async function runHadafmandiSend() {
    if (!trId || mohebBusy || hadafBusy) return;
    setHadafBusy(true);
    setHadafOk(false);
    setLocalBanner(null);
    onError?.(null);
    onMessage?.("در حال ارسال به هدفمندی…");
    try {
      const res = await fetch("/api/wizard/mostamari/hadafmandi-send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ trId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        throw new Error(data.message || "ارسال به هدفمندی ناموفق بود");
      }
      const msg =
        String(data.message || "").trim() ||
        "ارسال به هدفمندی با موفقیت انجام شد.";
      setHadafOk(true);
      setLocalBanner(msg);
      onMessage?.(msg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setHadafOk(false);
      setLocalBanner(null);
      onError?.(msg);
      onMessage?.(null);
    } finally {
      setHadafBusy(false);
    }
  }

  function requestDownload() {
    if (!trId || !canDownload) return;
    setPartitionOpen(true);
    void refreshEstimate();
  }

  async function confirmDownload(partSizeOverride?: number) {
    if (!trId || !canDownload) return;
    const kind = format;
    const fmtLabel =
      kind === "armaghan-txt"
        ? "متن بانک (.txt)"
        : MOSTAMARI_EXPORT_FORMATS.find((f) => f.id === kind)?.labelFa || kind;
    onError?.(null);
    setLocalBanner(null);
    setDownloadBusy(true);

    const totalRows = Math.max(0, est?.rows || payedRowsHint || 0);
    const size = Math.max(
      0,
      Math.floor(
        format === "moheb-xlsx" || format === "moheb-csv"
          ? partSize
          : partSizeOverride != null
            ? partSizeOverride
            : partSize,
      ) || 0,
    );
    if (size <= 0) {
      const msg = "برای دانلود باید اندازه پارتیشن را وارد کنید";
      onError?.(msg);
      setLocalBanner(msg);
      setDownloadBusy(false);
      return;
    }
    const parts =
      !totalRows || totalRows > size ? Math.max(2, Math.ceil(Math.max(totalRows, size + 1) / size)) : 1;
    const split = !totalRows || totalRows > size;
    const sizeNote = est
      ? ` · حدود ${est.sizeFa} / ${est.rows.toLocaleString("fa-IR")} ردیف`
      : "";
    const partNote =
      parts > 1
        ? ` · پارتیشن ${parts.toLocaleString("fa-IR")} (هر کدام ${size.toLocaleString("fa-IR")} ردیف)`
        : "";
    const ext =
      kind === "armaghan-txt"
        ? "txt"
        : MOSTAMARI_EXPORT_FORMATS.find((f) => f.id === kind)?.ext || "csv";
    const baseName =
      kind === "armaghan-txt"
        ? `mostamari-bank-${trId}`
        : kind === "moheb-csv" || kind === "moheb-xlsx"
          ? `mostamari-moheb-${trId}`
          : kind === "person-report"
            ? `mostamari-person-report-${trId}`
            : `mostamari-paylist-${trId}`;

    onMessage?.(
      `دانلود «${fmtLabel}» شروع شد${sizeNote}${partNote}…`,
    );

    try {
      if (kind === "armaghan-txt") {
        if (!split) {
          await downloadUrlAsFile(
            `/api/wizard/mostamari/bank-export?trId=${trId}&ibn=all&partSize=${size}&part=1&parts=1`,
            `${baseName}.txt`,
          );
        } else {
          const partsQs = totalRows > 0 ? `&parts=${parts}` : "";
          await downloadUrlAsFile(
            `/api/wizard/mostamari/bank-export?trId=${trId}&ibn=all&bundle=zip&partSize=${size}${partsQs}`,
            `${baseName}-parts.zip`,
          );
        }
      } else if (kind === "person-report") {
        if (!split) {
          await downloadUrlAsFile(
            `/api/wizard/mostamari/export?trId=${trId}&format=person-report&partSize=${size}&part=1&parts=1`,
            `${baseName}.xlsx`,
          );
        } else {
          const partsQs = totalRows > 0 ? `&parts=${parts}` : "";
          await downloadUrlAsFile(
            `/api/wizard/mostamari/export?trId=${trId}&format=person-report&bundle=zip&partSize=${size}${partsQs}`,
            `${baseName}-parts.zip`,
          );
        }
      } else {
        const baseQs = `trId=${trId}&format=${encodeURIComponent(kind)}&ibn=all&nation=all`;
        if (!split) {
          await downloadUrlAsFile(
            `/api/wizard/mostamari/export?${baseQs}&partSize=${size}&part=1&parts=1`,
            `${baseName}.${ext}`,
          );
        } else {
          const archiveName = `${baseName}-parts.zip`;
          const partsQs = totalRows > 0 ? `&parts=${parts}` : "";
          await downloadUrlAsFile(
            `/api/wizard/mostamari/export?${baseQs}&bundle=zip&partSize=${size}${partsQs}`,
            archiveName,
          );
        }
      }
      setPartitionOpen(false);
      onMessage?.(`دانلود «${fmtLabel}» انجام شد`);
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      onError?.(msg);
      onMessage?.(null);
      setLocalBanner(msg);
    } finally {
      setDownloadBusy(false);
    }
  }

  if (!open || !trId) return null;

  return (
    <>
      {!partitionOpen ? (
        <div
          className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="mostamari-bank-export-title"
          onClick={onClose}
        >
          <div
            className="panel w-full max-w-lg max-h-[85vh] overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 shrink-0 px-5 pt-5 pb-3">
              <div>
                <h3
                  id="mostamari-bank-export-title"
                  className="font-[family-name:var(--font-display)] text-xl"
                >
                  دانلود دیسکت
                </h3>
                <p className="text-xs text-[var(--ink-soft)] mt-1">
                  تراکنش #{trId}
                  {estBusy
                    ? " · در حال برآورد حجم…"
                    : est
                      ? ` · حدود ${est.rows.toLocaleString("fa-IR")} ردیف · حدود ${est.sizeFa}`
                      : payedRowsHint > 0
                        ? ` · ${payedRowsHint.toLocaleString("fa-IR")} ردیف`
                        : ""}
                </p>
              </div>
              <button
                type="button"
                className="btn btn-ghost text-sm"
                onClick={onClose}
              >
                بستن
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5 space-y-4 text-sm">
              {localBanner ? (
                <div className="rounded-lg border border-[var(--bad)]/30 bg-[#fde6e9]/50 px-3 py-2 text-xs leading-5">
                  {localBanner}
                </div>
              ) : null}
              <div className="rounded-xl border border-[var(--line)] bg-[var(--paper)] p-3 text-xs space-y-1.5">
                <p className="leading-6">{suggestMostamariExport(est?.rows || payedRowsHint).reasonFa}</p>
                <p className="text-[var(--ink-soft)]">
                  پیشنهاد:{" "}
                  <strong>
                    {MOSTAMARI_EXPORT_FORMATS.find(
                      (item) => item.id === suggestMostamariExport(est?.rows || payedRowsHint).format,
                    )?.labelFa || "فرمت محب"}
                  </strong>
                  {" · "}
                  زمان تقریبی: {suggestMostamariExport(est?.rows || payedRowsHint).etaFa}
                </p>
                <p className="text-[var(--ink-soft)] leading-5">
                  {suggestMostamariExport(est?.rows || payedRowsHint).waitTipFa}
                </p>
                <button
                  type="button"
                  className="btn btn-ghost text-xs"
                  onClick={() => {
                    const next = suggestMostamariExport(est?.rows || payedRowsHint).format;
                    setFormat(next);
                    void refreshEstimate(next);
                  }}
                >
                  اعمال پیشنهاد قالب
                </button>
              </div>
              <label className="block space-y-1 text-sm">
                <span className="font-semibold">قالب فایل</span>
                <select
                  className="w-full rounded-lg border border-[var(--line)] bg-transparent px-3 py-2 text-sm"
                  value={format}
                  onChange={(e) => {
                    const next = e.target.value as MostamariExportFormat | "armaghan-txt";
                    setFormat(next);
                    void refreshEstimate(next);
                  }}
                >
                  {MOSTAMARI_EXPORT_FORMATS.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.labelFa}
                    </option>
                  ))}
                  <option value="armaghan-txt">متن بانک (.txt)</option>
                </select>
              </label>

              {showOrgExtras ? (
                <div className="space-y-3 rounded-xl border border-[var(--line)] bg-[var(--paper)] p-3">
                  <div>
                    <p className="font-semibold text-sm">
                      Mst_131500 · مستمری سازمان
                    </p>
                    <p className="text-xs text-[var(--ink-soft)] leading-5 mt-0.5">
                      Ky=Mst_131500 — سرویس‌های جانبی (نمایشی تا اتصال API واقعی)
                    </p>
                  </div>
                  {localBanner ? (
                    <div
                      className={`rounded-lg px-3 py-2 text-xs leading-5 ${
                        mohebApproved || hadafOk
                          ? "bg-[#e8f4ee] text-[#1f7a4d]"
                          : "bg-[var(--paper)] text-[var(--ink)]"
                      }`}
                    >
                      {localBanner}
                    </div>
                  ) : null}
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className={`btn text-xs inline-flex items-center justify-center flex-1 min-w-[10rem] ${
                        mohebApproved ? "btn-primary" : "btn-ghost"
                      }`}
                      disabled={mohebBusy || hadafBusy}
                      title="اعتبارسنجی نمایشی با سامانه محب"
                      onClick={() => void runMohebValidation()}
                    >
                      {mohebBusy
                        ? "در حال اعتبارسنجی…"
                        : mohebApproved
                          ? "تایید شده توسط محب ✓"
                          : "اعتبارسنجی با سامانه محب"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary text-xs inline-flex items-center justify-center flex-1 min-w-[10rem]"
                      disabled={mohebBusy || hadafBusy}
                      title="ارسال نمایشی به وب‌سرویس هدفمندی (~۵ ثانیه)"
                      onClick={() => void runHadafmandiSend()}
                    >
                      {hadafBusy
                        ? "در حال ارسال به هدفمندی…"
                        : hadafOk
                          ? "ارسال شد ✓"
                          : "ارسال به هدفمندی"}
                    </button>
                  </div>
                </div>
              ) : null}

              <button
                type="button"
                className="btn btn-primary w-full justify-center"
                disabled={!canDownload || mohebBusy || hadafBusy || downloadBusy}
                onClick={requestDownload}
              >
                {downloadBusy ? <LoadingSpinner size="sm" inline /> : null}
                دانلود
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <DiskettePartitionDialog
        open={partitionOpen}
        titleId="mostamari-partition-title"
        subtitle={
          format === "armaghan-txt"
            ? "متن بانک (.txt)"
            : MOSTAMARI_EXPORT_FORMATS.find((item) => item.id === format)?.labelFa
        }
        rows={est?.rows || payedRowsHint || 0}
        partSize={partSize}
        sizeLocked={format === "moheb-xlsx" || format === "moheb-csv"}
        busy={downloadBusy || !canDownload}
        error={localBanner}
        onPartSize={setPartSize}
        onBack={() => setPartitionOpen(false)}
        onConfirm={() => void confirmDownload(partSize)}
      />
    </>
  );
}
