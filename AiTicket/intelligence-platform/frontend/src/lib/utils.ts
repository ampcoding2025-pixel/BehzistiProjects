import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

export function toFaDigits(input: string | number): string {
  return String(input)
    .replace(/\d/g, (d) => FA_DIGITS[Number(d)]!)
    .replace(/[٠-٩]/g, (d) => FA_DIGITS["٠١٢٣٤٥٦٧٨٩".indexOf(d)]!);
}

export function formatFaNumber(value: number, digits = 0) {
  return new Intl.NumberFormat("fa-IR", {
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  }).format(value);
}

export function formatFaPercent(value: number, digits = 1) {
  return `${formatFaNumber(value, digits)}٪`;
}

/** Normalize CookieFlow delay raw value to days for manager charts/labels. */
export function delayRawToDays(raw: number | null | undefined): number {
  if (raw == null || !Number.isFinite(raw) || raw <= 0) return 0;
  if (raw >= 1000) return Math.round((raw / 86400) * 10) / 10;
  if (raw >= 100) return Math.round((raw / (60 * 24)) * 10) / 10;
  return Math.round(raw * 10) / 10;
}

export function formatFaDelayDays(raw: number | null | undefined): string {
  return `${formatFaNumber(delayRawToDays(raw), 1)} روز`;
}
