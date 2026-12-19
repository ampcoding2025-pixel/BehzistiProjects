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
  | "budget-form";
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
  ...MOSTAMARI_EXPORT_FORMATS.filter((format) => format.id !== "moheb-xlsx"),
  {
    id: "budget-form",
    labelFa: "فرم بودجه (اکسل)",
    ext: "xlsx",
    mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    hintFa:
      "جدول محوری مراکز (فرم بودجه): استان، مرکز، شناسه، حساب، ماهیت مجوز و باندهای مبلغ",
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
