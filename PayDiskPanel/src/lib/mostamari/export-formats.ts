/** Client-safe export format catalog (no DB imports). */

export type MostamariExportFormat =
  | "csv"
  | "tsv"
  | "csv-excel"
  | "moheb-csv"
  | "moheb-xlsx"
  | "person-report";

/** Which pay rows to include in the diskette file. */
export type MostamariExportIbnScope = "all" | "with-ibn" | "without-ibn";

/** Filter by Person.IsIranian for diskette / Moheb. */
export type MostamariExportNationScope = "all" | "iranian" | "non-iranian";

export const MOSTAMARI_EXPORT_IBN_SCOPES: Array<{
  id: MostamariExportIbnScope;
  labelFa: string;
  hintFa: string;
  fileSuffix: string;
}> = [
  {
    id: "with-ibn",
    labelFa: "با شبا",
    hintFa: "فقط ردیف‌هایی که شماره شبا دارند",
    fileSuffix: "with-ibn",
  },
  {
    id: "without-ibn",
    labelFa: "بدون شبا",
    hintFa: "فقط ردیف‌های فاقد شبا (برای قرنطینه/پیگیری)",
    fileSuffix: "without-ibn",
  },
  {
    id: "all",
    labelFa: "همه (با و بدون شبا)",
    hintFa: "کل لیست پرداخت این تراکنش",
    fileSuffix: "all",
  },
];

export const MOSTAMARI_EXPORT_NATION_SCOPES: Array<{
  id: MostamariExportNationScope;
  labelFa: string;
  hintFa: string;
  fileSuffix: string;
}> = [
  {
    id: "iranian",
    labelFa: "ایرانی",
    hintFa: "فقط افراد با ملیت ایرانی",
    fileSuffix: "iranian",
  },
  {
    id: "all",
    labelFa: "همه (ایرانی و غیر ایرانی)",
    hintFa: "بدون فیلتر ملیت",
    fileSuffix: "all-nation",
  },
  {
    id: "non-iranian",
    labelFa: "غیر ایرانی",
    hintFa: "فقط اتباع غیر ایرانی",
    fileSuffix: "non-iranian",
  },
];

/** Moheb CSV headers — order matches the Moheb template (LTR as in the sheet). */
export const MOSTAMARI_MOHEB_COLS = [
  "شناسه واریز",
  "مبلغ درخواستی (ریال)",
  "شناسه ملی واحد مجری",
  "آیا دریافت کننده کسب و کار حقیقی است؟ (0=خیر / 1=بله)",
  "تاریخ تولد ذینفع",
  "شناسه/کد ملی گیرنده/ذینفع",
  "شماره شبا مقصد",
] as const;

export const MOSTAMARI_EXPORT_FORMATS: Array<{
  id: MostamariExportFormat;
  labelFa: string;
  ext: string;
  mime: string;
  hintFa: string;
}> = [
  {
    id: "csv-excel",
    labelFa: "اکسل (CSV)",
    ext: "csv",
    mime: "text/csv; charset=utf-8",
    hintFa: "باز شدن درست در اکسل با حفظ صفرهای کدملی — مناسب لیست‌های کوچک/متوسط",
  },
  {
    id: "csv",
    labelFa: "CSV",
    ext: "csv",
    mime: "text/csv; charset=utf-8",
    hintFa: "استاندارد CSV؛ حجم متوسط و سازگار با بیشتر نرم‌افزارها",
  },
  {
    id: "tsv",
    labelFa: "TSV (متن جدولی)",
    ext: "tsv",
    mime: "text/tab-separated-values; charset=utf-8",
    hintFa: "سبک‌ترین و سریع‌ترین خروجی — کمترین زمان انتظار برای لیست‌های بزرگ",
  },
  {
    id: "moheb-csv",
    labelFa: "فرمت محب",
    ext: "csv",
    mime: "text/csv; charset=utf-8",
    hintFa:
      "CSV استاندارد محب؛ شناسه با صفرهای ابتدایی در متن فایل حفظ می‌شود. برای جلوگیری از تبدیل خودکار شناسه، XLSX را انتخاب کنید.",
  },
  {
    id: "moheb-xlsx",
    labelFa: "فرمت محب (Excel)",
    ext: "xlsx",
    mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    hintFa:
      "قالب هفت‌ستونهٔ محب؛ شناسه/کد ملی گیرنده به‌صورت سلول متنی ذخیره می‌شود تا صفرهای ابتدایی حفظ شوند.",
  },
  {
    id: "person-report",
    labelFa: "فرم گزارش (اکسل)",
    ext: "xlsx",
    mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    hintFa:
      "جدول افراد و خلاصه محل تأمین در یک شیت؛ خلاصه شامل تعداد، مبلغ هر نفر و جمع مبلغ برای بررسی محاسبه",
  },
];

export type MostamariExportAdvice = {
  format: MostamariExportFormat;
  reasonFa: string;
  waitTipFa: string;
  /** Rough wall-clock hint for the operator (streaming). */
  etaFa: string;
};

/**
 * Suggest format by row count: Excel-friendly for small lists,
 * lighter CSV mid-range, TSV for large (min wait / size).
 */
export function suggestMostamariExport(
  rowCount: number,
): MostamariExportAdvice {
  const n = Math.max(0, Math.floor(rowCount) || 0);
  const waitTipFa =
    "دانلود به‌صورت جریانی است: مرورگر فایل را همزمان با ساخت ذخیره می‌کند؛ کل فایل در حافظه جمع نمی‌شود.";

  let format: MostamariExportFormat;
  let reasonFa: string;
  if (n <= 15_000) {
    format = "csv-excel";
    reasonFa =
      "تعداد ردیف‌ها متوسط/کم است — قالب اکسل (CSV) برای باز کردن مستقیم در Excel و حفظ کدملی پیشنهاد می‌شود.";
  } else if (n <= 80_000) {
    format = "csv";
    reasonFa =
      "لیست نسبتاً بزرگ است — CSV استاندارد تعادل خوبی بین سازگاری و حجم دارد.";
  } else {
    format = "tsv";
    reasonFa =
      "لیست خیلی بزرگ است — TSV سبک‌ترین قالب است و معمولاً کمترین زمان انتظار را دارد.";
  }

  // Rough ETA: ~2–4k rows/sec streamed on lab; show soft bands only.
  let etaFa: string;
  if (n <= 5_000) etaFa = "معمولاً کمتر از چند ثانیه";
  else if (n <= 30_000) etaFa = "حدود چند ثانیه تا حدود یک دقیقه";
  else if (n <= 100_000) etaFa = "حدود یک تا چند دقیقه (بسته به شبکه و سرور)";
  else etaFa = "چند دقیقه یا بیشتر — پنجرهٔ دانلود مرورگر را باز نگه دارید";

  return { format, reasonFa, waitTipFa, etaFa };
}
