import type { AllowedSqlProc } from "@/lib/worker/whitelist";
import { MOSTAMARI_KY_BY_TYPE } from "@/lib/auth/disk-types";

export type MostamariTypeId =
  | "mst-base"
  | "mst-hadafmandi"
  | "mst-hagh-family"
  | "mst-hagh-spinal"
  | "mst-emdad"
  /** ContinusPaymentSupplyLocation 51 — پدر/مادر زیستی */
  | "mst-negahdari-bio"
  /** ContinusPaymentSupplyLocation 52 — جد پدری */
  | "mst-negahdari-jad"
  /** ContinusPaymentSupplyLocation 53 — خانواده جایگزین / فرزندان مستقل */
  | "mst-negahdari-jaygozin"
  /** ContinusPaymentSupplyLocation 39 — ماده ۲۷ */
  | "mst-made27"
  /** ContinusPaymentSupplyLocation 41 — لوازم بهداشتی */
  | "mst-lavazem"
  /** ContinusPaymentSupplyLocation 43 — حق پرستاری حسی/چندگانه */
  | "mst-hagh-hessi"
  /** ContinusPaymentSupplyLocation 54 — حق پرستاری اتیسم */
  | "mst-hagh-otism";

/**
 * Logical ops steps from «مراحل تهیه دیسکت مستمری».
 * Pipelines below pick which apply per transaction type.
 */
export type MostamariStepId =
  | "type"
  | "define"
  | "sayahMatch"
  | "calculate"
  | "report"
  | "ibn"
  | "payList"
  | "pairSync"
  | "bankPrep"
  | "approve"
  | "postPay";

export type MostamariStepDef = {
  id: MostamariStepId;
  /** Persian UI label */
  label: string;
  /** Short English (tooltips / docs) */
  labelEn: string;
  /** Operator may skip without blocking approve */
  optional?: boolean;
  /** Shown under the step panel */
  hintFa?: string;
  hintEn?: string;
};

export const MOSTAMARI_STEP_CATALOG: Record<MostamariStepId, MostamariStepDef> = {
  type: {
    id: "type",
    label: "نوع",
    labelEn: "Type",
  },
  define: {
    id: "define",
    label: "تعریف",
    labelEn: "Define",
  },
  sayahMatch: {
    id: "sayahMatch",
    label: "تطبیق شبا",
    labelEn: "Sayah Sheba match",
  },
  calculate: {
    id: "calculate",
    label: "محاسبه",
    labelEn: "Calculate",
  },
  report: {
    id: "report",
    label: "پیش‌نویس گزارش مبلغ",
    labelEn: "Draft money report",
  },
  ibn: {
    id: "ibn",
    label: "شبا تکراری",
    labelEn: "IBN duplicates",
  },
  payList: {
    id: "payList",
    label: "لیست پرداخت",
    labelEn: "Pay list",
  },
  pairSync: {
    id: "pairSync",
    label: "هم‌ترازی",
    labelEn: "Pair sync",
    optional: true,
  },
  bankPrep: {
    id: "bankPrep",
    label: "دیسکت بانک",
    labelEn: "Bank disk prep",
    optional: true,
  },
  approve: {
    id: "approve",
    label: "تایید",
    labelEn: "Approve",
  },
  postPay: {
    id: "postPay",
    label: "پس از پرداخت",
    labelEn: "Post-pay",
    optional: true,
  },
};

export type MostamariTypeDef = {
  id: MostamariTypeId;
  titleFa: string;
  shortFa: string;
  ky: string;
  proc: AllowedSqlProc;
  /**
   * ContinusPaymentSupplyLocationId when the calc is a single-supply type.
   * Shown in step-1 dropdown like یارانه (`#51 · …`). Null for multi-supply (base/هدفمندی).
   */
  supplyLocationId?: number | null;
  /** Pipeline after type is chosen (includes type as first step for stepper). */
  pipeline: MostamariStepId[];
  note?: string;
  noteEn?: string;
};

/** Dropdown / ACL label — same pattern as یارانه `#id · shortFa`. */
export function mostamariTypeSelectLabel(
  t: Pick<MostamariTypeDef, "shortFa" | "ky" | "supplyLocationId">,
): string {
  if (t.supplyLocationId != null && t.supplyLocationId > 0) {
    return `#${t.supplyLocationId} · ${t.shortFa}`;
  }
  return `${t.ky} · ${t.shortFa}`;
}

/**
 * Per-type orchestration from the ops document.
 * Optional steps appear in the pipeline but can be skipped in the UI.
 */
export const MOSTAMARI_TYPES: MostamariTypeDef[] = [
  {
    id: "mst-base",
    shortFa: "مستمری سازمان",
    titleFa: "مستمری از محل اعتبارات سازمان",
    ky: MOSTAMARI_KY_BY_TYPE["mst-base"],
    proc: "CalculateTransaction",
    supplyLocationId: null,
    pipeline: [
      "type",
      "define",
      "sayahMatch",
      "calculate",
      "report",
      "payList",
      "pairSync",
      "approve",
      "bankPrep",
      "postPay",
    ],
    note: "مستمری پایه؛ در صورت نیاز با افزایش هم‌تراز شود.",
  },
  {
    id: "mst-hadafmandi",
    shortFa: "افزایش مستمری",
    titleFa: "افزایش مستمری از محل هدفمندی",
    ky: MOSTAMARI_KY_BY_TYPE["mst-hadafmandi"],
    proc: "CalculateHadafmandi",
    supplyLocationId: null,
    pipeline: [
      "type",
      "define",
      "sayahMatch",
      "calculate",
      "report",
      "pairSync",
      "approve",
      "postPay",
    ],
    note: "در ۱۴۰۴ اغلب با مستمری تجمیع؛ برای سقف بودجه ممکن است دو تراکنش و کنسل یکی لازم باشد.",
  },
  {
    id: "mst-hagh-family",
    shortFa: "حق پرستاری خانواده",
    titleFa: "حق پرستاری خانواده محور",
    ky: MOSTAMARI_KY_BY_TYPE["mst-hagh-family"],
    proc: "CalculateHaghParastariFamily",
    supplyLocationId: 40,
    pipeline: [
      "type",
      "define",
      "sayahMatch",
      "calculate",
      "report",
      "ibn",
      "payList",
      "approve",
      "bankPrep",
      "postPay",
    ],
    note: "همان مسیر تعریف؛ قبل از لیست، شباهای تکراری را بررسی کنید.",
  },
  {
    id: "mst-hagh-spinal",
    shortFa: "حق پرستاری نخاعی",
    titleFa: "حق پرستاری ضایعه نخاعی",
    ky: MOSTAMARI_KY_BY_TYPE["mst-hagh-spinal"],
    proc: "CalculateHaghParastari",
    supplyLocationId: 37,
    pipeline: [
      "type",
      "define",
      "sayahMatch",
      "calculate",
      "report",
      "ibn",
      "payList",
      "approve",
      "bankPrep",
      "postPay",
    ],
    note: "همان مسیر تعریف؛ قبل از لیست، شباهای تکراری را بررسی کنید.",
  },
  {
    id: "mst-emdad",
    shortFa: "کمک هزینه امداد",
    titleFa: "کمک هزینه امداد",
    ky: MOSTAMARI_KY_BY_TYPE["mst-emdad"],
    proc: "CalculateEmdad",
    supplyLocationId: 8,
    pipeline: [
      "type",
      "define",
      "sayahMatch",
      "calculate",
      "report",
      "ibn",
      "payList",
      "approve",
      "bankPrep",
      "postPay",
    ],
    note: "همان مسیر تعریف؛ شبا تکراری و به‌روزرسانی شبای مددجویان جدید.",
  },
  {
    id: "mst-negahdari-bio",
    shortFa: "نگهداری فرزندان — زیستی",
    titleFa: "کمک هزینه نگهداری از فرزندان تحت سرپرستی پدر یا مادر زیستی",
    ky: MOSTAMARI_KY_BY_TYPE["mst-negahdari-bio"],
    proc: "CalculateNegahdariBio",
    supplyLocationId: 51,
    pipeline: [
      "type",
      "define",
      "sayahMatch",
      "calculate",
      "report",
      "ibn",
      "payList",
      "approve",
      "bankPrep",
      "postPay",
    ],
    note: "ContinusPaymentSupplyLocationId=51",
  },
  {
    id: "mst-negahdari-jad",
    shortFa: "نگهداری فرزندان — جد پدری",
    titleFa: "کمک هزینه نگهداری از فرزندان تحت سرپرستی پدر بزرگ (جد پدری)",
    ky: MOSTAMARI_KY_BY_TYPE["mst-negahdari-jad"],
    proc: "CalculateNegahdariJad",
    supplyLocationId: 52,
    pipeline: [
      "type",
      "define",
      "sayahMatch",
      "calculate",
      "report",
      "ibn",
      "payList",
      "approve",
      "bankPrep",
      "postPay",
    ],
    note: "ContinusPaymentSupplyLocationId=52",
  },
  {
    id: "mst-negahdari-jaygozin",
    shortFa: "نگهداری فرزندان — جایگزین",
    titleFa:
      "کمک هزینه نگهداری از فرزندان تحت سرپرستی در خانواده جایگزین و فرزندان مستقل",
    ky: MOSTAMARI_KY_BY_TYPE["mst-negahdari-jaygozin"],
    proc: "CalculateNegahdariJaygozin",
    supplyLocationId: 53,
    pipeline: [
      "type",
      "define",
      "sayahMatch",
      "calculate",
      "report",
      "ibn",
      "payList",
      "approve",
      "bankPrep",
      "postPay",
    ],
    note: "ContinusPaymentSupplyLocationId=53",
  },
  {
    id: "mst-made27",
    shortFa: "ماده ۲۷",
    titleFa: "کمک هزینه معیشت ماده ۲۷ قانون حمایت از معلولین",
    ky: MOSTAMARI_KY_BY_TYPE["mst-made27"],
    proc: "CalculateMade27",
    supplyLocationId: 39,
    pipeline: [
      "type",
      "define",
      "sayahMatch",
      "calculate",
      "report",
      "ibn",
      "payList",
      "approve",
      "bankPrep",
      "postPay",
    ],
    note: "ContinusPaymentSupplyLocationId=39 · Ky=MADE27",
  },
  {
    id: "mst-lavazem",
    shortFa: "لوازم بهداشتی",
    titleFa: "کمک هزینه تامین لوازم بهداشتی",
    ky: MOSTAMARI_KY_BY_TYPE["mst-lavazem"],
    proc: "CalculateLavazembehdashti",
    supplyLocationId: 41,
    pipeline: [
      "type",
      "define",
      "sayahMatch",
      "calculate",
      "report",
      "ibn",
      "payList",
      "approve",
      "bankPrep",
      "postPay",
    ],
    note: "ContinusPaymentSupplyLocationId=41 · Ky=Behdashti",
  },
  {
    id: "mst-hagh-hessi",
    shortFa: "حق پرستاری حسی/چندگانه",
    titleFa: "حق پرستاری افراد دارای معلولیت‌های حسی و چندگانه",
    ky: MOSTAMARI_KY_BY_TYPE["mst-hagh-hessi"],
    proc: "CalculateHaghParastariHessi",
    supplyLocationId: 43,
    pipeline: [
      "type",
      "define",
      "sayahMatch",
      "calculate",
      "report",
      "ibn",
      "payList",
      "approve",
      "bankPrep",
      "postPay",
    ],
    note: "ContinusPaymentSupplyLocationId=43 · Ky=Mst_H_PRSTRI",
  },
  {
    id: "mst-hagh-otism",
    shortFa: "حق پرستاری اتیسم",
    titleFa: "حق پرستاری افراد دارای اختلال طیف اتیسم",
    ky: MOSTAMARI_KY_BY_TYPE["mst-hagh-otism"],
    proc: "CalculateHaghParastariOtism",
    supplyLocationId: 54,
    pipeline: [
      "type",
      "define",
      "sayahMatch",
      "calculate",
      "report",
      "ibn",
      "payList",
      "approve",
      "bankPrep",
      "postPay",
    ],
    note: "ContinusPaymentSupplyLocationId=54 · Ky=Mst_O_PARASTARI",
  },
];

/** Fallback stepper before a type is chosen. */
export const MOSTAMARI_STEPS_UNTIL_TYPE: MostamariStepId[] = ["type", "define"];

export function getMostamariType(id: string | null | undefined) {
  return MOSTAMARI_TYPES.find((t) => t.id === id) || null;
}

export function inferMostamariTypeFromKy(ky: string | null | undefined) {
  const k = (ky || "").trim();
  if (!k) return null;
  return MOSTAMARI_TYPES.find((t) => t.ky.toLowerCase() === k.toLowerCase()) || null;
}

/** Normalize Arabic/Persian letters + strip ZWNJ so title matching works on legacy titles. */
export function normalizeFaText(text: string) {
  return (text || "")
    .replace(/[\u200c\u200d\u200e\u200f\u0640]/g, "") // ZWNJ/ZWMJ/marks/tatweel
    .replace(/[يى]/g, "ی")
    .replace(/[ك]/g, "ک")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .toLowerCase();
}

/**
 * Guess panel type from title/description when Ky is null (common on older txns).
 */
export function inferMostamariTypeFromTitle(
  text: string | null | undefined,
): MostamariTypeId | null {
  const t = normalizeFaText(String(text || ""));
  if (!t.trim()) return null;
  // Negahdari farzandan — check before generic «خانواده» / nursing.
  if (/زیست|پدر\s*یا\s*مادر|neg_bio|negahdari.?bio/.test(t)) {
    return "mst-negahdari-bio";
  }
  if (/جد\s*پدر|پدر\s*بزرگ|neg_jad|negahdari.?jad/.test(t)) {
    return "mst-negahdari-jad";
  }
  if (/جایگزین|جايگزين|فرزندان\s*مستقل|neg_jay|negahdari.?jay/.test(t)) {
    return "mst-negahdari-jaygozin";
  }
  if (/ماده\s*27|ماده\s*۲۷|made\s*27|made27/.test(t)) return "mst-made27";
  if (/لوازم\s*بهداشت|behdasht|lavazem/.test(t)) return "mst-lavazem";
  if (/خانواده|family|f_prstri|f-prstri/.test(t)) return "mst-hagh-family";
  if (/اتیسم|اوتيسم|اوتیسم|autism|otesm|otism/.test(t)) return "mst-hagh-otism";
  if (/حسی|حسي|چندگانه|hessi|h_prstri/.test(t)) return "mst-hagh-hessi";
  if (/نخاع|spinal|پرستاری|پرستاري|parastari|hagh/.test(t)) return "mst-hagh-spinal";
  if (/امداد|emdad/.test(t)) return "mst-emdad";
  if (/هدفمند|hadaf|افزایش|افزايش/.test(t)) return "mst-hadafmandi";
  if (/مستمری|مستمري|mostamari|mst_131500/.test(t)) return "mst-base";
  return null;
}

/** Ky first, then title/description. */
export function inferMostamariType(opts: {
  ky?: string | null;
  title?: string | null;
  description?: string | null;
}) {
  return (
    inferMostamariTypeFromKy(opts.ky) ||
    inferMostamariTypeFromTitle(
      `${opts.title || ""} ${opts.description || ""}`,
    ) ||
    null
  );
}

export function pipelineForType(typeId: MostamariTypeId | "" | null | undefined): MostamariStepDef[] {
  const t = typeId ? getMostamariType(typeId) : null;
  const ids =
    t?.pipeline ??
    ["type", "define", "sayahMatch", "calculate", "report", "payList", "approve"];
  return ids.map((id) => MOSTAMARI_STEP_CATALOG[id]);
}

export function stepIndexInPipeline(
  pipeline: MostamariStepDef[],
  id: MostamariStepId,
) {
  return pipeline.findIndex((s) => s.id === id);
}

export function nextPipelineStep(
  pipeline: MostamariStepDef[],
  id: MostamariStepId,
): MostamariStepId | null {
  const i = stepIndexInPipeline(pipeline, id);
  if (i < 0 || i >= pipeline.length - 1) return null;
  return pipeline[i + 1].id;
}

export function prevPipelineStep(
  pipeline: MostamariStepDef[],
  id: MostamariStepId,
): MostamariStepId | null {
  const i = stepIndexInPipeline(pipeline, id);
  if (i <= 0) return null;
  return pipeline[i - 1].id;
}

/** @deprecated use pipelineForType — kept for old imports */
export const MOSTAMARI_STEPS = pipelineForType("mst-base");

export function nextMostamariStep(id: MostamariStepId): MostamariStepId | null {
  return nextPipelineStep(MOSTAMARI_STEPS, id);
}

/** Convenience: nursing/emdad need IBN step in pipeline */
export function typeNeedsIbn(typeId: MostamariTypeId | "" | null) {
  const p = pipelineForType(typeId);
  return p.some((s) => s.id === "ibn");
}
