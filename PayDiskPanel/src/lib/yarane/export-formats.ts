/** Client-safe yarane export format catalog (no DB imports). */

import {
  MOSTAMARI_EXPORT_FORMATS,
  MOSTAMARI_EXPORT_IBN_SCOPES,
  MOSTAMARI_EXPORT_NATION_SCOPES,
  type MostamariExportFormat,
  type MostamariExportIbnScope,
  type MostamariExportNationScope,
} from "@/lib/mostamari/export-formats";

export type YaraneExportFormat =
  | MostamariExportFormat
  | "financial-doc"
  | "budget-form"
  | "night-care-report"
  | "kalabarg";
export type YaraneExportIbnScope = MostamariExportIbnScope;
export type YaraneExportNationScope = MostamariExportNationScope;

export const YARANE_EXPORT_IBN_SCOPES = MOSTAMARI_EXPORT_IBN_SCOPES;
export const YARANE_EXPORT_NATION_SCOPES = MOSTAMARI_EXPORT_NATION_SCOPES;

export const YARANE_EXPORT_FORMATS: Array<{
  id: YaraneExportFormat;
  labelFa: string;
  ext: string;
  mime: string;
  hintFa: string;
}> = [
  ...MOSTAMARI_EXPORT_FORMATS.map(
    (format) => {
      if (format.id === "moheb-csv") {
        return {
          ...format,
          hintFa:
            "CSV محب با یک ردیف برای هر مرکز: جمع مبلغ افراد همان مرکز، شناسه ملی مرکز و شبای مرکز",
        };
      }
      if (format.id === "moheb-xlsx") {
        return {
          ...format,
          hintFa:
            "قالب هفت‌ستونهٔ محب در اکسل؛ هر مرکز یک ردیف با جمع مبلغ افراد آن مرکز است و ستون‌ها جدا می‌مانند",
        };
      }
      if (format.id === "person-report") {
        return {
          ...format,
          labelFa: "گزارش تجمیعی مراکز (اکسل)",
          hintFa:
            "یک جدول یکپارچه برای همه محل‌های تأمین؛ با خلاصه تعداد افراد، مبلغ هر نفر، جمع مبلغ و مراکز یکتا به تفکیک محل تأمین",
        };
      }
      return format;
    },
  ),
  {
    id: "budget-form",
    labelFa: "فرم بودجه (اکسل)",
    ext: "xlsx",
    mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    hintFa:
      "قالب فرم بودجه‌ای: استان، مرکز، شناسه، ماهیت مجوز، حساب و ستون‌های گروهی تعداد/مبلغ با جمع کل",
  },
  {
    id: "night-care-report",
    labelFa: "گزارش شبانه‌روزی (اکسل)",
    ext: "xlsx",
    mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    hintFa:
      "قالب شبانه‌روزی محل تأمین ۲؛ تجمیع بر اساس مرکز، با شناسه ملی مرکز و تفکیک شش گروه پرداخت",
  },
  {
    id: "kalabarg",
    labelFa: "فرمت کالابرگ (Excel)",
    ext: "xlsx",
    mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    hintFa:
      "قالب کالابرگ: اطلاعات فرد و مرکز به‌همراه شبا و مشخصات صاحب امتیاز از اطلاعات پرسنلی مرکز",
  },
  {
    id: "financial-doc",
    labelFa: "فرمت سند مالی (اکسل)",
    ext: "xlsx",
    mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    hintFa:
      "فایل اکسل واقعی (.xlsx) مطابق قالب سند مالی / کلیک‌ویو — تجمیع مراکز و ستون‌های مبلغ",
  },
];
