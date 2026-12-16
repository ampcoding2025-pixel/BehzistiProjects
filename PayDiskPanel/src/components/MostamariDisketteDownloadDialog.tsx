"use client";

import { useEffect, useState } from "react";
import { UiSelect } from "@/components/UiSelect";
import {
  downloadUrlAsFile,
  downloadUrlsAsFiles,
} from "@/lib/browser-download";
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
    "tsv",
  );
  const [nationScope, setNationScope] =
    useState<MostamariExportNationScope>("iranian");
  const [partSize, setPartSize] = useState(20_000);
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

  async function refreshEstimate(
    scope: MostamariExportIbnScope = "all",
    formatOverride?: MostamariExportFormat | "armaghan-txt",
    nationOverride?: MostamariExportNationScope,
  ) {
    if (!trId) return;
    const kind = formatOverride ?? format;
    const nation = nationOverride ?? nationScope;
    if (kind === "armaghan-txt") {
      const rows = payedRowsHint > 0 ? payedRowsHint : est?.rows || 0;
      const bytes = rows * 32;
      const sizeFa =
        bytes >= 1024 * 1024 * 1024
          ? `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
          : bytes >= 1024 * 1024
            ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
            : `${Math.max(1, Math.round(bytes / 1024))} KB`;
      setEst(rows > 0 ? { rows, sizeFa } : null);
      return;
    }
    setEstBusy(true);
    try {
      const res = await fetch(
        `/api/wizard/mostamari/export?trId=${trId}&format=${encodeURIComponent(kind)}&ibn=${encodeURIComponent(scope)}&nation=${encodeURIComponent(nation)}&estimate=1`,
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
    if (format === "armaghan-txt" || format === "person-report") {
      void confirmDownload(ibnScope, 0);
      return;
    }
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
    setPartitionOpen(false);
    setPendingIbn(null);

    const totalRows = Math.max(0, est?.rows || 0);
    const size =
      kind === "armaghan-txt"
        ? 0
        : Math.max(
            0,
            Math.floor(
              partSizeOverride != null ? partSizeOverride : partSize,
            ) || 0,
          );
    const parts =
      size > 0 && totalRows > size ? Math.ceil(totalRows / size) : 1;
    const sizeNote = est
      ? ` · حدود ${est.sizeFa} / ${est.rows.toLocaleString("fa-IR")} ردیف`
      : "";
    const partNote =
      parts > 1
        ? ` · پارتیشن ${parts.toLocaleString("fa-IR")} (هر کدام ${size.toLocaleString("fa-IR")} ردیف)`
        : "";
    const ext =
      kind === "tsv"
        ? "tsv"
        : kind === "armaghan-txt"
          ? "txt"
          : kind === "person-report"
            ? "xlsx"
            : "csv";
    const baseName =
      kind === "armaghan-txt"
        ? `mostamari-bank-${trId}`
        : kind === "moheb-csv"
          ? `mostamari-moheb-${trId}`
          : kind === "person-report"
            ? `mostamari-person-report-${trId}`
            : `mostamari-paylist-${trId}`;

    onClose();

    try {
      if (kind === "armaghan-txt") {
        onMessage?.(
          `دانلود دیسکت «${fmtLabel}» (${scopeLabel} · ${nationLabel})${sizeNote} شروع شد…`,
        );
        await downloadUrlAsFile(
          `/api/wizard/mostamari/bank-export?trId=${trId}&ibn=${encodeURIComponent(ibnScope)}`,
          `${baseName}.txt`,
        );
        onMessage?.(
          `دانلود دیسکت «${fmtLabel}» تمام شد — فایل ${baseName}.txt`,
        );
        return;
      }

      if (kind === "person-report") {
        onMessage?.(`دانلود «${fmtLabel}» شروع شد…`);
        await downloadUrlAsFile(
          `/api/wizard/mostamari/export?trId=${trId}&format=person-report`,
          `${baseName}.xlsx`,
        );
        onMessage?.(
          `دانلود «${fmtLabel}» تمام شد — فایل ${baseName}.xlsx`,
        );
        return;
      }

      const baseQs = `trId=${trId}&format=${encodeURIComponent(kind)}&ibn=${encodeURIComponent(ibnScope)}&nation=${encodeURIComponent(nationScope)}`;
      if (parts <= 1) {
        onMessage?.(
          `دانلود دیسکت «${fmtLabel}» (${scopeLabel} · ${nationLabel})${sizeNote} شروع شد…`,
        );
        await downloadUrlAsFile(
          `/api/wizard/mostamari/export?${baseQs}`,
          `${baseName}.${ext}`,
        );
        onMessage?.(
          `دانلود دیسکت «${fmtLabel}» تمام شد — فایل ${baseName}.${ext}`,
        );
        return;
      }

      const jobs = Array.from({ length: parts }, (_, i) => {
        const p = i + 1;
        const partPad = String(p).padStart(2, "0");
        return {
          url: `/api/wizard/mostamari/export?${baseQs}&part=${p}&partSize=${size}&parts=${parts}`,
          fileName: `${baseName}-par${partPad}.${ext}`,
        };
      });
      onMessage?.(
        `دانلود پارتیشن‌های «${fmtLabel}» شروع شد${partNote}${sizeNote}…`,
      );
      await downloadUrlsAsFiles(jobs, (done, total) => {
        onMessage?.(
          `دانلود پارتیشن ${done.toLocaleString("fa-IR")} از ${total.toLocaleString("fa-IR")}…`,
        );
      });
      onMessage?.(
        `دانلود «${fmtLabel}» تمام شد${partNote} — فایل‌ها با پسوند .${ext} ذخیره شدند.`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      onError?.(msg);
      onMessage?.(null);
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
              <fieldset className="space-y-2">
                <legend className="font-semibold text-sm mb-1">قالب فایل</legend>
                <p className="text-xs text-[var(--ink-soft)] leading-5 mb-1">
                  «فرم گزارش» جدول افراد با استان/شبا/مبلغ است. «فرمت محب» قالب CSV
                  هفت‌ستونهٔ سامانه محب است. TSV معمولاً برای لیست کامل سریع‌تر است.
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
                        {f.id === "moheb-csv" ? (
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
                    خروجی اکسل: ردیف، استان، نام، نام خانوادگی، کد ملی، شبای
                    محاسبه‌شده، مبلغ پرداختی + جمع کل. فیلتر شبا/ملیت اعمال
                    نمی‌شود.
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
                      {format === "moheb-csv"
                        ? "خروجی محب: شناسه واریز، مبلغ، واحد مجری، حقیقی بودن، تاریخ تولد، کد ملی گیرنده/صاحب حساب، شبا مقصد."
                        : "همه ستون‌ها حفظ می‌شوند."}{" "}
                      {format !== "armaghan-txt"
                        ? "پس از انتخاب محدوده شبا، پنجرهٔ پارتیشن‌بندی باز می‌شود."
                        : "دانلود بلافاصله در مرورگر شروع می‌شود."}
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
                  disabled={!canDownload || mohebBusy || hadafBusy}
                  onClick={() => requestDownload("all")}
                >
                  دانلود فرم گزارش (اکسل)
                </button>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {MOSTAMARI_EXPORT_IBN_SCOPES.map((scope) => (
                    <button
                      key={scope.id}
                      type="button"
                      className="btn btn-primary text-xs inline-flex items-center gap-1.5 flex-1 min-w-[8rem] justify-center"
                      disabled={!canDownload || mohebBusy || hadafBusy}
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

      {partitionOpen && pendingIbn ? (
        <div
          className="fixed inset-0 z-[60] grid place-items-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="mostamari-partition-title"
          onClick={() => {
            setPartitionOpen(false);
            setPendingIbn(null);
          }}
        >
          <div
            className="w-full max-w-md max-h-[85vh] overflow-hidden rounded-2xl bg-white shadow-xl border border-[var(--line)] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-[var(--line)] flex items-start justify-between gap-3">
              <div>
                <h2
                  id="mostamari-partition-title"
                  className="font-semibold text-lg"
                >
                  پارتیشن‌بندی دانلود
                </h2>
                <p className="text-xs text-[var(--ink-soft)] mt-1">
                  {
                    MOSTAMARI_EXPORT_IBN_SCOPES.find((s) => s.id === pendingIbn)
                      ?.labelFa
                  }
                  {estBusy
                    ? " · در حال برآورد…"
                    : est
                      ? ` · ${est.rows.toLocaleString("fa-IR")} ردیف`
                      : ""}
                </p>
              </div>
              <button
                type="button"
                className="btn btn-ghost text-xs"
                onClick={() => {
                  setPartitionOpen(false);
                  setPendingIbn(null);
                }}
              >
                بستن
              </button>
            </div>
            <div className="p-4 space-y-3 text-sm">
              <p className="text-xs text-[var(--ink-soft)] leading-5">
                اندازه هر پارتیشن را مشخص کنید. تعداد پارتیشن از روی برآورد ردیف
                محاسبه می‌شود و همه به‌صورت موازی دانلود می‌شوند (پسوند فایل مثل
                par02).
              </p>
              <label className="flex flex-wrap items-center gap-2">
                <span className="text-[var(--ink-soft)]">اندازه پارتیشن</span>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  className="w-32 rounded-lg border border-[var(--line)] px-2 py-1.5 bg-white"
                  value={partSize}
                  onChange={(e) =>
                    setPartSize(
                      Math.max(0, Math.floor(Number(e.target.value) || 0)),
                    )
                  }
                />
                <span className="text-xs text-[var(--ink-soft)]">ردیف</span>
              </label>
              <p className="text-xs text-[var(--ink-soft)]">
                {(() => {
                  const rows = Math.max(0, est?.rows || 0);
                  const size = Math.max(0, Math.floor(partSize) || 0);
                  if (size <= 0) {
                    return "۰ = یک فایل واحد (بدون پارتیشن)";
                  }
                  if (!rows) {
                    return `اندازه ${size.toLocaleString("fa-IR")} — پس از برآورد، تعداد پارتیشن نمایش داده می‌شود`;
                  }
                  const parts = rows > size ? Math.ceil(rows / size) : 1;
                  return parts > 1
                    ? `پارتیشن ${parts.toLocaleString("fa-IR")} · هر کدام حداکثر ${size.toLocaleString("fa-IR")} ردیف از ${rows.toLocaleString("fa-IR")} ردیف`
                    : `یک فایل کافی است (کل ${rows.toLocaleString("fa-IR")} ردیف ≤ ${size.toLocaleString("fa-IR")})`;
                })()}
              </p>
            </div>
            <div className="px-4 py-3 border-t border-[var(--line)] flex flex-wrap gap-2 justify-end">
              <button
                type="button"
                className="btn btn-ghost text-xs"
                onClick={() => {
                  setPartitionOpen(false);
                  setPendingIbn(null);
                }}
              >
                بازگشت
              </button>
              <button
                type="button"
                className="btn btn-primary text-xs"
                disabled={!canDownload}
                onClick={() => void confirmDownload(pendingIbn, partSize)}
              >
                شروع دانلود
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
