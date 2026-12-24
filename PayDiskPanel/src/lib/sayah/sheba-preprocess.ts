/**
 * Data-entry cleanup for center national/legal id and Sheba
 * before Sayah or a Moheb diskette download.
 */

import { cleanShebaRaw, normalizeShebaId } from "@/lib/sayah/tatbigh";

export type PreprocessIssue = {
  code: string;
  label: string;
};

export type CenterIdentityInput = {
  nationalIdRaw: unknown;
  shebaRaw: unknown;
  isPersonal: boolean;
};

export type CenterIdentityFix = {
  rawNid: string;
  rawSheba: string;
  correctedNid: string;
  correctedSheba: string;
  issues: PreprocessIssue[];
  changed: boolean;
  missingNid: boolean;
  missingSheba: boolean;
  broken: boolean;
  readyForSayah: boolean;
  accountOwnerType: "1" | "2";
  sayahNationalId: string;
  sayahLegalId: string;
};

/** Format is enough to ask Sayah. A remaining checksum issue must not skip the corrected call. */
export function sendableForSayah(fix: CenterIdentityFix): boolean {
  const nid = (
    fix.accountOwnerType === "2" ? fix.sayahLegalId : fix.sayahNationalId
  ).replace(/\D/g, "");
  if (!/^IR\d{24}$/.test(fix.correctedSheba)) return false;
  if (fix.accountOwnerType === "2") return nid.length === 11;
  return nid.length === 10;
}

function text(value: unknown): string {
  return value == null ? "" : String(value);
}

function digitsOnly(value: string): string {
  return value
    .replace(/[۰-۹]/g, (ch) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(ch)))
    .replace(/[٠-٩]/g, (ch) => String("٠١٢٣٤٥٦٧٨٩".indexOf(ch)))
    .replace(/\D/g, "");
}

export function personalNidChecksumOk(id: string): boolean {
  if (!/^\d{10}$/.test(id)) return false;
  if (/^(\d)\1{9}$/.test(id)) return false;
  const d = id.split("").map(Number);
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += d[i]! * (10 - i);
  const r = sum % 11;
  return r < 2 ? d[9] === r : d[9] === 11 - r;
}

export function legalIdChecksumOk(id: string): boolean {
  if (!/^\d{11}$/.test(id)) return false;
  const d = id.split("").map(Number);
  const factor = d[9]! + 2;
  const coef = [29, 27, 23, 19, 17, 29, 27, 23, 19, 17];
  let sum = 0;
  for (let i = 0; i < 10; i++) sum += (d[i]! + factor) * coef[i]!;
  let r = sum % 11;
  if (r === 10) r = 0;
  return r === d[10];
}

export function shebaChecksumOk(sheba: string): boolean {
  const t = sheba.toUpperCase().replace(/\s/g, "");
  if (!/^IR\d{24}$/.test(t)) return false;
  const rearr = t.slice(4) + t.slice(0, 4);
  const num = rearr.replace(/[A-Z]/g, (ch) => String(ch.charCodeAt(0) - 55));
  let rem = 0;
  for (const ch of num) rem = (rem * 10 + Number(ch)) % 97;
  return rem === 1;
}

function push(issues: PreprocessIssue[], code: string, label: string) {
  if (!issues.some((item) => item.code === code)) issues.push({ code, label });
}

function inspectSheba(raw: string, issues: PreprocessIssue[]): string {
  const original = raw;
  if (!original.trim() || /^null$/i.test(original.trim())) {
    push(issues, "missing-sheba", "فاقد شبا");
    return "";
  }
  if (original !== original.trim()) {
    push(issues, "sheba-edge-space", "فاصله در ابتدا یا انتهای شبا");
  }
  if (/\s/.test(original.trim())) {
    push(issues, "sheba-inner-space", "فاصله داخل شماره شبا");
  }
  if (/[۰-۹٠-٩]/.test(original)) {
    push(issues, "sheba-persian-digit", "رقم فارسی یا عربی در شبا");
  }
  const trimmed = original.trim();
  if (/^ir/i.test(trimmed) && trimmed.slice(0, 2) !== "IR") {
    push(issues, "sheba-ir-case", "حروف IR در ابتدای شبا با حروف کوچک نوشته شده");
  }
  if (/^lR/i.test(trimmed) && !/^ir/i.test(trimmed)) {
    push(issues, "sheba-l-as-i", "حرف l کوچک به‌جای I در ابتدای شبا");
  }
  const cleaned = cleanShebaRaw(original);
  if (cleaned.cleaned && !cleaned.hadIr) {
    push(issues, "sheba-missing-ir", "پیشوند IR در ابتدای شبا نیست");
  }
  if (cleaned.hadIr && cleaned.digits.length >= 22 && cleaned.digits.length < 24) {
    push(issues, "sheba-short", "طول شبا کوتاه است و صفر ابتدایی کم دارد");
  }
  if (cleaned.digits.length > 24) {
    push(issues, "sheba-long", "طول شبا بیشتر از ۲۴ رقم است");
    return cleaned.cleaned || original.trim();
  }
  const normalized = normalizeShebaId(original);
  if (!normalized) {
    push(issues, "sheba-invalid", "شبا پس از اصلاح هم قالب استاندارد IR و ۲۴ رقم ندارد");
    return cleaned.cleaned || original.trim();
  }
  if (!shebaChecksumOk(normalized)) {
    push(issues, "sheba-checksum", "رقم کنترل شبا نادرست است");
  }
  if (normalized !== original.trim()) {
    // Differences already labeled above; keep the corrected value.
  }
  return normalized;
}

function inspectNid(
  raw: string,
  isPersonal: boolean,
  issues: PreprocessIssue[],
): string {
  if (!raw.trim() || /^null$/i.test(raw.trim())) {
    push(issues, "missing-nid", "فاقد شناسه ملی/حقوقی");
    return "";
  }
  if (raw !== raw.trim()) {
    push(issues, "nid-edge-space", "فاصله در ابتدا یا انتهای شناسه");
  }
  if (/\s/.test(raw.trim())) {
    push(issues, "nid-inner-space", "فاصله داخل شناسه");
  }
  if (/[^\d\s۰-۹٠-٩]/.test(raw.trim())) {
    push(issues, "nid-non-digit", "نویسه غیرعددی در شناسه");
  }
  if (/[۰-۹٠-٩]/.test(raw)) {
    push(issues, "nid-persian-digit", "رقم فارسی یا عربی در شناسه");
  }
  const digits = digitsOnly(raw);
  if (!digits) {
    push(issues, "missing-nid", "فاقد شناسه ملی/حقوقی");
    return "";
  }

  const legal = !isPersonal || digits.length >= 11;
  if (legal) {
    if (digits.length < 11) {
      push(issues, "nid-missing-zero", "صفر ابتدای شناسه حقوقی کم است");
      const padded = digits.padStart(11, "0");
      if (!legalIdChecksumOk(padded)) {
        push(issues, "nid-checksum", "رقم کنترل شناسه حقوقی نادرست است");
      }
      return padded;
    }
    if (digits.length > 11) {
      push(issues, "nid-long", "طول شناسه حقوقی بیشتر از ۱۱ رقم است");
      return digits;
    }
    if (!legalIdChecksumOk(digits)) {
      push(issues, "nid-checksum", "رقم کنترل شناسه حقوقی نادرست است");
    }
    return digits;
  }

  if (digits.length < 10) {
    push(issues, "nid-missing-zero", "صفر ابتدای کد ملی کم است");
    const padded = digits.padStart(10, "0");
    if (!personalNidChecksumOk(padded)) {
      push(issues, "nid-checksum", "رقم کنترل کد ملی نادرست است");
    }
    return padded;
  }
  if (digits.length > 10) {
    push(issues, "nid-long", "طول کد ملی بیشتر از ۱۰ رقم است");
    return digits;
  }
  if (!personalNidChecksumOk(digits)) {
    push(issues, "nid-checksum", "رقم کنترل کد ملی نادرست است");
  }
  return digits;
}

export function preprocessCenterIdentity(
  input: CenterIdentityInput,
): CenterIdentityFix {
  const rawNid = text(input.nationalIdRaw);
  const rawSheba = text(input.shebaRaw);
  const issues: PreprocessIssue[] = [];
  const correctedNid = inspectNid(rawNid, input.isPersonal, issues);
  const correctedSheba = inspectSheba(rawSheba, issues);
  const missingNid = issues.some((item) => item.code === "missing-nid");
  const missingSheba = issues.some((item) => item.code === "missing-sheba");
  const nidDigits = correctedNid.replace(/\D/g, "");
  const legal = !input.isPersonal || nidDigits.length === 11;
  const nidOk = legal
    ? legalIdChecksumOk(nidDigits)
    : personalNidChecksumOk(nidDigits);
  const shebaOk =
    !!correctedSheba &&
    /^IR\d{24}$/.test(correctedSheba) &&
    shebaChecksumOk(correctedSheba);
  const changed =
    correctedNid !== rawNid.trim() ||
    correctedSheba !== rawSheba.trim() ||
    issues.length > 0;
  return {
    rawNid,
    rawSheba,
    correctedNid,
    correctedSheba,
    issues,
    changed: changed && (correctedNid !== rawNid || correctedSheba !== rawSheba || issues.length > 0),
    missingNid,
    missingSheba,
    broken: missingNid || missingSheba || !nidOk || !shebaOk,
    readyForSayah: nidOk && shebaOk,
    accountOwnerType: legal ? "2" : "1",
    sayahNationalId: legal ? "0" : nidDigits,
    sayahLegalId: legal ? nidDigits : "0",
  };
}

export function issueLabels(issues: PreprocessIssue[]): string {
  return issues.map((item) => item.label).join("؛ ");
}

/** Format-only download value. Checksum failures stay visible and are not invented. */
export function downloadNid(raw: unknown, isPersonal: boolean): string {
  const fix = preprocessCenterIdentity({
    nationalIdRaw: raw,
    shebaRaw: "IR000000000000000000000000",
    isPersonal,
  });
  return fix.correctedNid || text(raw).trim();
}

export function downloadSheba(raw: unknown): string {
  const fix = preprocessCenterIdentity({
    nationalIdRaw: "0000000000",
    shebaRaw: raw,
    isPersonal: true,
  });
  if (fix.correctedSheba && /^IR\d{24}$/.test(fix.correctedSheba)) {
    return fix.correctedSheba;
  }
  return text(raw).trim();
}
