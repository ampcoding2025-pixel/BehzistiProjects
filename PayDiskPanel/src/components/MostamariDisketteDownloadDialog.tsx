"use client";

import { useEffect, useState } from "react";
import { UiSelect } from "@/components/UiSelect";
import { DiskettePartitionDialog } from "@/components/DiskettePartitionDialog";
import { downloadUrlAsFile } from "@/lib/browser-download";
import {
  MOSTAMARI_EXPORT_FORMATS,
  MOSTAMARI_EXPORT_IBN_SCOPES,
  MOSTAMARI_EXPORT_NATION_SCOPES,
  type MostamariExportFormat,
  type MostamariExportIbnScope,
  type MostamariExportNationScope,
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
 * Shared diskette download prompt (format + nationality + شبا scope + partition)
 * used by the mostamari stepper and the approved-transactions list.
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
  const [nationScope, setNationScope] =
    useState<MostamariExportNationScope>("all");
  const [partSize, setPartSize] = useState(19500);
  const [est, setEst] = useState<{ rows: number; sizeFa: string } | null>(null);
  const [estBusy, setEstBusy] = useState(false);
  const [partitionOpen, setPartitionOpen] = useState(false);
  const [pendingIbn, setPendingIbn] = useState<MostamariExportIbnScope | null>(
    null,
  );
  const [mohebBusy, setMohebBusy] = useState(false);
  const [mohebApproved, setMohebApproved] = useState(false);
  const [hadafBusy, setHadafBusy] = useState(false);
  const [hadafOk, setHadafOk] = useState(false);
  const [localBanner, setLocalBanner] = useState<string | null>(null);
  const [downloadBusy, setDownloadBusy] = useState(false);

  async function refreshEstimate(
    scope: MostamariExportIbnScope = "all",
    formatOverride?: MostamariExportFormat | "armaghan-txt",
    nationOverride?: MostamariExportNationScope,
  ) {
    if (!trId) return;
    const kind = formatOverride ?? format;
    const nation = nationOverride ?? nationScope;
    setEstBusy(true);
    try {
      const res = await fetch(
        kind === "armaghan-txt"
          ? `/api/wizard/mostamari/bank-export?trId=${trId}&ibn=${encodeURIComponent(scope)}&estimate=1`
          : `/api/wizard/mostamari/export?trId=${trId}&format=${encodeURIComponent(kind)}&ibn=${encodeURIComponent(scope)}&nation=${encodeURIComponent(nation)}&estimate=1`,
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
    setPendingIbn(null);
    setMohebBusy(false);
    setMohebApproved(false);
    setHadafBusy(false);
    setHadafOk(false);
    setLocalBanner(null);
    setDownloadBusy(false);
    void refreshEstimate("all");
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

  function requestDownload(ibnScope: MostamariExportIbnScope) {
    if (!trId || !canDownload) return;
    setPendingIbn(ibnScope);
    setPartitionOpen(true);
    void refreshEstimate(ibnScope);
  }

  async function confirmDownload(
    ibnScope: MostamariExportIbnScope,
    partSizeOverride?: number,
  ) {
    if (!trId || !canDownload) return;
    const scopeLabel =
      MOSTAMARI_EXPORT_IBN_SCOPES.find((s) => s.id === ibnScope)?.labelFa ||
      ibnScope;
    const nationLabel =
      MOSTAMARI_EXPORT_NATION_SCOPES.find((s) => s.id === nationScope)
        ?.labelFa || nationScope;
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
      Math.floor(partSizeOverride != null ? partSizeOverride : partSize) || 0,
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
      `دانلود «${fmtLabel}» شروع شد (${scopeLabel} · ${nationLabel})${sizeNote}${partNote}…`,
    );

    try {
      if (kind === "armaghan-txt") {
        if (!split) {
          await downloadUrlAsFile(
            `/api/wizard/mostamari/bank-export?trId=${trId}&ibn=${encodeURIComponent(ibnScope)}&partSize=${size}&part=1&parts=1`,
            `${baseName}.txt`,
          );
        } else {
          const partsQs = totalRows > 0 ? `&parts=${parts}` : "";
          await downloadUrlAsFile(
            `/api/wizard/mostamari/bank-export?trId=${trId}&ibn=${encodeURIComponent(ibnScope)}&bundle=zip&partSize=${size}${partsQs}`,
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
        const baseQs = `trId=${trId}&format=${encodeURIComponent(kind)}&ibn=${encodeURIComponent(ibnScope)}&nation=${encodeURIComponent(nationScope)}`;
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
      setPendingIbn(null);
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
          className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="mostamari-bank-export-title"
          onClick={onClose}
        >
          <div
            className="w-full max-w-lg max-h-[85vh] overflow-hidden rounded-2xl bg-white shadow-xl border border-[var(--line)] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-[var(--line)] flex items-start justify-between gap-3">
              <div>
                <h2
                  id="mostamari-bank-export-title"
                  className="font-semibold text-lg"
                >
                  دانلود دیسکت
                </h2>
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
                className="btn btn-ghost text-xs"
                onClick={onClose}
              >
                بستن
              </button>
            </div>

            <div className="p-4 overflow-y-auto min-h-0 flex-1 space-y-4 text-sm">
              {localBanner ? (
                <div className="rounded-lg border border-[var(--bad)]/30 bg-[#fde6e9]/50 px-3 py-2 text-xs leading-5">
                  {localBanner}
                </div>
              ) : null}
              <fieldset className="space-y-2">
                <legend className="font-semibold text-sm mb-1">قالب فایل</legend>
                <p className="text-xs text-[var(--ink-soft)] leading-5 mb-1">
                  «فرم گزارش» جدول افراد با استان/شبا/مبلغ است. خروجی محب هم CSV و هم Excel دارد؛ در Excel شناسه گیرنده به‌صورت متن ذخیره می‌شود تا صفرهای ابتدایی حفظ شوند. TSV معمولاً برای لیست کامل سریع‌تر است.
                </p>
                {MOSTAMARI_EXPORT_FORMATS.map((f) => (
                  <label
                    key={f.id}
                    className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 cursor-pointer ${
                      format === f.id
                        ? "border-[var(--accent)] bg-[var(--paper)]"
                        : "border-[var(--line)]"
                    }`}
                  >
                    <input
                      type="radio"
                      name={`mostamari-bank-export-format-${trId}`}
                      className="mt-1"
                      checked={format === f.id}
                      onChange={() => {
                        setFormat(f.id);
                        void refreshEstimate("all", f.id);
                      }}
                    />
                    <span className="min-w-0">
                      <span className="font-medium">
                        {f.labelFa}
                        {f.id === "tsv" ? (
                          <span className="ms-2 text-[10px] text-[var(--accent)]">
                            سریع‌تر
                          </span>
                        ) : null}
                        {f.id === "moheb-csv" || f.id === "moheb-xlsx" ? (
                          <span className="ms-2 text-[10px] text-[var(--accent)]">
                            قالب محب
                          </span>
                        ) : null}
                      </span>
                      <span className="block text-xs text-[var(--ink-soft)] leading-5 mt-0.5">
                        {f.hintFa}
                      </span>
                    </span>
                  </label>
                ))}
                <label
                  className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 cursor-pointer ${
                    format === "armaghan-txt"
                      ? "border-[var(--accent)] bg-[var(--paper)]"
                      : "border-[var(--line)]"
                  }`}
                >
                  <input
                    type="radio"
                    name={`mostamari-bank-export-format-${trId}`}
                    className="mt-1"
                    checked={format === "armaghan-txt"}
                    onChange={() => {
                      setFormat("armaghan-txt");
                      void refreshEstimate("all", "armaghan-txt");
                    }}
                  />
                  <span className="min-w-0">
                    <span className="font-medium">متن بانک (.txt)</span>
                    <span className="block text-xs text-[var(--ink-soft)] leading-5 mt-0.5">
                      فایل ثابت‌عرض برای تحویل بانک
                    </span>
                  </span>
                </label>
              </fieldset>

              {format === "person-report" ? (
                <div className="space-y-2">
                  <p className="font-semibold text-sm">فرم گزارش</p>
                  <p className="text-xs text-[var(--ink-soft)] leading-5">
                    خروجی اکسل: همه افراد در یک جدول، به‌همراه خلاصه محل تأمین
                    شامل تعداد، مبلغ هر نفر و جمع مبلغ برای بررسی محاسبه.
                    فیلتر شبا/ملیت اعمال نمی‌شود.
                  </p>
                </div>
              ) : (
                <>
                  <div className="space-y-2">
                    <p className="font-semibold text-sm">ملیت دریافت‌کننده</p>
                    <p className="text-xs text-[var(--ink-soft)] leading-5">
                      فیلتر بر اساس ایرانی بودن شخص در لیست پرداخت.
                    </p>
                    <UiSelect
                      value={nationScope}
                      onChange={(v) => {
                        const next = (
                          v === "iranian" || v === "non-iranian" || v === "all"
                            ? v
                            : "iranian"
                        ) as MostamariExportNationScope;
                        setNationScope(next);
                        void refreshEstimate("all", undefined, next);
                      }}
                      options={MOSTAMARI_EXPORT_NATION_SCOPES.map((s) => ({
                        value: s.id,
                        label: s.labelFa,
                      }))}
                    />
                  </div>

                  <div className="space-y-2">
                    <p className="font-semibold text-sm">دانلود بر اساس شبا</p>
                    <p className="text-xs text-[var(--ink-soft)] leading-5">
                      {format === "moheb-csv" || format === "moheb-xlsx"
                        ? "خروجی محب: شناسه واریز، مبلغ، واحد مجری، حقیقی بودن، تاریخ تولد، کد ملی گیرنده/صاحب حساب، شبا مقصد."
                        : "همه ستون‌ها حفظ می‌شوند."}{" "}
                      پس از انتخاب محدوده شبا، اندازه پارتیشن را وارد کنید.
                    </p>
                  </div>
                </>
              )}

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
            </div>

            <div className="px-4 py-3 border-t border-[var(--line)] flex flex-col gap-2 shrink-0">
              {format === "person-report" ? (
                <button
                  type="button"
                  className="btn btn-primary text-xs w-full justify-center"
                  disabled={!canDownload || mohebBusy || hadafBusy || downloadBusy}
                  onClick={() => requestDownload("all")}
                >
                  {downloadBusy ? "در حال دانلود…" : "دانلود فرم گزارش (اکسل)"}
                </button>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {MOSTAMARI_EXPORT_IBN_SCOPES.map((scope) => (
                    <button
                      key={scope.id}
                      type="button"
                      className="btn btn-primary text-xs inline-flex items-center gap-1.5 flex-1 min-w-[8rem] justify-center"
                      disabled={!canDownload || mohebBusy || hadafBusy || downloadBusy}
                      title={scope.hintFa}
                      onClick={() => requestDownload(scope.id)}
                    >
                      {scope.labelFa}
                    </button>
                  ))}
                </div>
              )}
              <button
                type="button"
                className="btn btn-ghost text-xs self-end"
                disabled={mohebBusy || hadafBusy}
                onClick={onClose}
              >
                انصراف
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <DiskettePartitionDialog
        open={partitionOpen && !!pendingIbn}
        titleId="mostamari-partition-title"
        subtitle={
          MOSTAMARI_EXPORT_IBN_SCOPES.find((s) => s.id === pendingIbn)?.labelFa
        }
        rows={est?.rows || payedRowsHint || 0}
        partSize={partSize}
        busy={downloadBusy || !canDownload}
        error={localBanner}
        onPartSize={setPartSize}
        onBack={() => {
          setPartitionOpen(false);
          setPendingIbn(null);
        }}
        onConfirm={() => {
          if (pendingIbn) void confirmDownload(pendingIbn, partSize);
        }}
      />
    </>
  );
}
