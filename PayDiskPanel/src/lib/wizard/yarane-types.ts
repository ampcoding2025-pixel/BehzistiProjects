import { ACTIVE_SUPPLY_LOCATIONS } from "@/lib/supply-locations";

/** Ops-doc یارانه types (مراحل تهیه دیسکت یارانه مراکز) — primary picker. */
export type YaraneDocType = {
  supplyLocationId: number;
  titleFa: string;
  shortFa: string;
  fromDoc: boolean;
};

export const YARANE_DOC_TYPES: YaraneDocType[] = [
  { supplyLocationId: 2, shortFa: "شبانه روزی", titleFa: "یارانه مراکز غیر دولتی شبانه روزی توانبخشی", fromDoc: true },
  { supplyLocationId: 3, shortFa: "فرزندان / کودکان", titleFa: "یارانه فرزندان نگهداری‌شده در مراکز کودکان و نوجوانان", fromDoc: true },
  { supplyLocationId: 7, shortFa: "ویزیت در منزل", titleFa: "یارانه مراکز ارائه خدمات توانبخشی در منزل", fromDoc: true },
  { supplyLocationId: 8, shortFa: "مراقبت در منزل", titleFa: "یارانه مراکز مراقبت در منزل", fromDoc: true },
  { supplyLocationId: 9, shortFa: "روزانه توانبخشی", titleFa: "یارانه مراکز غیر دولتی روزانه توانبخشی", fromDoc: true },
  { supplyLocationId: 25, shortFa: "خانه حمایتی سالمندان", titleFa: "یارانه خانه‌های حمایتی توانبخشی سالمندان", fromDoc: true },
  { supplyLocationId: 35, shortFa: "خانه حمایتی روانی", titleFa: "یارانه خانه‌های حمایتی بیماران روانی مزمن", fromDoc: true },
  { supplyLocationId: 39, shortFa: "توانمندسازی اعتیاد", titleFa: "یارانه مراکز توانمندسازی و صیانت اجتماعی بهبودیافتگان اعتیاد", fromDoc: true },
  { supplyLocationId: 43, shortFa: "مدیریت مورد", titleFa: "یارانه مرکز مدیریت مورد", fromDoc: true },
  { supplyLocationId: 50, shortFa: "CBR شهری", titleFa: "برنامه توانبخشی مبتنی بر جامعه شهری (CBR)", fromDoc: true },
  { supplyLocationId: 51, shortFa: "CBR روستایی", titleFa: "برنامه توانبخشی مبتنی بر جامعه (CBR) روستایی", fromDoc: true },
  { supplyLocationId: 66, shortFa: "بهبود تغذیه روزانه", titleFa: "یارانه کمک‌هزینه بهبود تغذیه خدمت‌گیرندگان مراکز روزانه", fromDoc: true },
];

const DOC_IDS = new Set(YARANE_DOC_TYPES.map((t) => t.supplyLocationId));

/** Extra active MakeOverSupplyLocation rows not listed in the ops-doc monthly set. */
export const YARANE_EXTRA_TYPES: YaraneDocType[] = ACTIVE_SUPPLY_LOCATIONS.filter(
  (s) => !DOC_IDS.has(s.id),
).map((s) => ({
  supplyLocationId: s.id,
  shortFa: s.titleFa.length > 40 ? `${s.titleFa.slice(0, 38)}…` : s.titleFa,
  titleFa: s.titleFa,
  fromDoc: false,
}));

export function getYaraneDocType(supplyLocationId: number) {
  return (
    YARANE_DOC_TYPES.find((t) => t.supplyLocationId === supplyLocationId) ||
    YARANE_EXTRA_TYPES.find((t) => t.supplyLocationId === supplyLocationId) ||
    null
  );
}

export function isKnownYaraneSupply(supplyLocationId: number) {
  return !!getYaraneDocType(supplyLocationId);
}

/**
 * Yarane pipeline:
 * preprocess → Sayah → draft calc → report → سامانه محب → تایید ذی‌حساب → ارسال نامه → آماده پرداخت
 * Diskette download starts at سامانه محب and stays available after that.
 */
export const WIZARD_STEPS = [
  { id: "family", label: "خانواده دیسکت", optional: false },
  { id: "type", label: "محل تأمین اعتبار", optional: false },
  { id: "shebaPreprocess", label: "پیش‌پردازش شبا و شناسه", optional: false },
  { id: "sayahMatch", label: "تطبیق شبا", optional: false },
  { id: "calculate", label: "محاسبه پیش‌نویس", optional: false },
  { id: "report", label: "گزارش پیش‌نویس", optional: false },
  { id: "moheb", label: "سامانه محب", optional: false },
  { id: "zihesab", label: "تایید ذی‌حساب", optional: false },
  { id: "letterSend", label: "ارسال نامه", optional: false },
  { id: "readyPay", label: "آماده پرداخت", optional: false },
] as const;

export type WizardStepId = (typeof WIZARD_STEPS)[number]["id"];

/** Legacy step ids still seen in URLs / older sessions. */
export function normalizeWizardStep(raw: string | null | undefined): WizardStepId {
  const id = String(raw || "").trim();
  if (id === "check" || id === "thresholds") return "report";
  if (id === "list" || id === "payList" || id === "diskette") return "report";
  if (id === "approve" || id === "finalApprove") return "moheb";
  if (id === "financial") return "readyPay";
  if (WIZARD_STEPS.some((s) => s.id === id)) return id as WizardStepId;
  return "shebaPreprocess";
}

/** Infer where to open the wizard for an existing MakeOver transaction. */
export function inferWizardStep(opts: {
  payedRows: number;
  key2?: string | null;
  approved?: boolean;
  zihesabApproved?: boolean;
}): WizardStepId {
  const hasList = opts.key2 != null && String(opts.key2).trim() !== "";
  if ((opts.approved || hasList) && opts.zihesabApproved === false) return "zihesab";
  if (opts.approved || hasList) return "readyPay";
  if (Number(opts.payedRows) > 0) return "moheb";
  return "shebaPreprocess";
}

export function nextWizardStep(id: WizardStepId): WizardStepId | null {
  const i = WIZARD_STEPS.findIndex((s) => s.id === id);
  if (i < 0 || i >= WIZARD_STEPS.length - 1) return null;
  return WIZARD_STEPS[i + 1].id;
}

export function prevWizardStep(id: WizardStepId): WizardStepId | null {
  const i = WIZARD_STEPS.findIndex((s) => s.id === id);
  if (i <= 0) return null;
  return WIZARD_STEPS[i - 1].id;
}
