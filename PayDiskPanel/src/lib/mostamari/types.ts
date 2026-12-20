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
  | "shebaPreprocess"
  | "sayahMatch"
  | "calculate"
  | "report"
  | "ibn"
  | "payList"
  | "pairSync"
  | "bankPrep"
  | "moheb"
  | "finalApprove"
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
  shebaPreprocess: {
    id: "shebaPreprocess",
    label: "پیش‌پردازش شبا و شناسه",
    labelEn: "Sheba preprocess",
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
  moheb: {
    id: "moheb",
    label: "سامانه محب",
    labelEn: "Moheb",
    optional: true,
  },
  finalApprove: {
    id: "finalApprove",
    label: "لیست پرداخت",
    labelEn: "Pay list after Moheb",
  },
  approve: {
    id: "approve",
    label: "ارسال نامه",
    labelEn: "Letter send",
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
      "shebaPreprocess",
      "sayahMatch",
      "calculate",
      "report",
      "payList",
      "moheb",
      "approve",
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
      "shebaPreprocess",
      "sayahMatch",
      "calculate",
      "report",
      "moheb",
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
      "shebaPreprocess",
      "sayahMatch",
      "calculate",
      "report",
      "ibn",
      "payList",
      "moheb",
      "approve",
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
      "shebaPreprocess",
      "sayahMatch",
      "calculate",
      "report",
      "ibn",
      "payList",
      "moheb",
      "approve",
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
      "shebaPreprocess",
      "sayahMatch",
      "calculate",
      "report",
      "ibn",
      "payList",
      "moheb",
      "approve",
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
      "shebaPreprocess",
      "sayahMatch",
      "calculate",
      "report",
      "ibn",
      "payList",
      "moheb",
      "approve",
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
      "shebaPreprocess",
      "sayahMatch",
      "calculate",
      "report",
      "ibn",
      "payList",
      "moheb",
      "approve",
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
      "shebaPreprocess",
      "sayahMatch",
      "calculate",
      "report",
      "ibn",
      "payList",
      "moheb",
      "approve",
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
      "shebaPreprocess",
      "sayahMatch",
      "calculate",
      "report",
      "ibn",
      "payList",
      "moheb",
      "approve",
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
      "shebaPreprocess",
      "sayahMatch",
      "calculate",
      "report",
      "ibn",
      "payList",
      "moheb",
      "approve",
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
      "shebaPreprocess",
      "sayahMatch",
      "calculate",
      "report",
      "ibn",
      "payList",
      "moheb",
      "approve",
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
      "shebaPreprocess",
      "sayahMatch",
      "calculate",
      "report",
      "ibn",
      "payList",
      "moheb",
      "approve",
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

/** Persist selected type ids on PayedTransaction.Description (survives reload). */
export const MOSTAMARI_TYPES_DESC_RE =
  /\[pdTypes:([^\]]+)\]/i;

export function encodeMostamariTypesMarker(
  typeIds: Array<MostamariTypeId | string>,
): string {
  const ids = [
    ...new Set(
      typeIds
        .map((x) => String(x || "").trim())
        .filter((s): s is MostamariTypeId => !!getMostamariType(s)),
    ),
  ];
  if (!ids.length) return "";
  return `[pdTypes:${ids.join(",")}]`;
}

export function parseMostamariTypeIdsFromText(
  text: string | null | undefined,
): MostamariTypeId[] {
  const raw = String(text || "");
  const m = raw.match(MOSTAMARI_TYPES_DESC_RE);
  if (!m?.[1]) return [];
  return [
    ...new Set(
      m[1]
        .split(/[,،\s]+/)
        .map((s) => s.trim())
        .filter((s): s is MostamariTypeId => !!getMostamariType(s)),
    ),
  ];
}

/** The three «نگهداری فرزندان» types (supplies 51/52/53). */
export const MOSTAMARI_NEGAHDARI_TYPE_IDS: MostamariTypeId[] = [
  "mst-negahdari-bio",
  "mst-negahdari-jad",
  "mst-negahdari-jaygozin",
];

/**
 * Recover multi-select when Title is «چند نوع (N)» but [pdTypes:] was never saved
 * (older creates). If N=3 and selection is within negahdari trio → use all three.
 */
export function recoverMostamariMultiTypes(opts: {
  title?: string | null;
  description?: string | null;
  selected?: MostamariTypeId[];
}): MostamariTypeId[] {
  const text = `${opts.title || ""} ${opts.description || ""}`;
  const fromMarker = parseMostamariTypeIdsFromText(text);
  if (fromMarker.length > 1) return fromMarker;
  const selected = (opts.selected || []).filter((id) => !!getMostamariType(id));
  const m = String(opts.title || "").match(/چند\s*نوع\s*\(\s*(\d+)\s*\)/);
  const n = m ? Number(m[1]) : 0;
  if (
    n === 3 &&
    selected.length > 0 &&
    selected.length < 3 &&
    selected.every((id) => MOSTAMARI_NEGAHDARI_TYPE_IDS.includes(id))
  ) {
    return [...MOSTAMARI_NEGAHDARI_TYPE_IDS];
  }
  if (fromMarker.length) return fromMarker;
  return selected;
}

/**
 * Guess panel type from title/description when Ky is null (common on older txns).
 */
export function inferMostamariTypeFromTitle(
  text: string | null | undefined,
): MostamariTypeId | null {
  const fromMarker = parseMostamariTypeIdsFromText(text);
  if (fromMarker.length) return fromMarker[0]!;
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

/** Old stepper ids that were removed from the pipeline. */
export function normalizeMostamariStep(raw: string | null | undefined): MostamariStepId | "" {
  const id = String(raw || "").trim();
  if (id === "pairSync" || id === "bankPrep" || id === "finalApprove") return "moheb";
  if ((MOSTAMARI_STEP_CATALOG as Record<string, unknown>)[id]) return id as MostamariStepId;
  return "";
}

/** Where an existing mostamari transaction should open. */
export function inferMostamariStep(opts: {
  payedRows: number;
  approved?: boolean;
  cancelled?: boolean;
}): MostamariStepId {
  if (opts.approved || opts.cancelled) return "postPay";
  if (Number(opts.payedRows) > 0) return "report";
  return "shebaPreprocess";
}

export function pipelineForType(typeId: MostamariTypeId | "" | null | undefined): MostamariStepDef[] {
  const t = typeId ? getMostamariType(typeId) : null;
  const ids =
    t?.pipeline ??
    ["type", "define", "shebaPreprocess", "sayahMatch", "calculate", "report", "payList", "moheb", "approve"];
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

/** ContinusPaymentSupplyLocationId list baked into each Calculate* SP. */
export function mostamariSupplyIdsForType(typeId: MostamariTypeId): number[] {
  const t = getMostamariType(typeId);
  if (t?.supplyLocationId != null && t.supplyLocationId > 0) {
    return [t.supplyLocationId];
  }
  switch (typeId) {
    case "mst-hadafmandi":
      return [
        1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21,
        22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 38,
      ];
    case "mst-base":
    default:
      return [
        1, 2, 3, 4, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23,
        24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 38,
      ];
  }
}

/** Merge pipelines when several types are selected (yarane-style multi). */
export function pipelineForTypes(
  typeIds: Array<MostamariTypeId | "" | null | undefined>,
): MostamariStepDef[] {
  const ids = [
    ...new Set(
      typeIds.filter((x): x is MostamariTypeId => !!x && !!getMostamariType(x)),
    ),
  ];
  if (ids.length <= 1) return pipelineForType(ids[0] || null);
  const order: MostamariStepId[] = [
    "type",
    "define",
    "shebaPreprocess",
    "sayahMatch",
    "calculate",
    "report",
    "ibn",
    "payList",
    "moheb",
    "approve",
    "postPay",
  ];
  const needed = new Set<MostamariStepId>();
  for (const id of ids) {
    for (const s of pipelineForType(id)) needed.add(s.id);
  }
  return order
    .filter((id) => needed.has(id))
    .map((id) => MOSTAMARI_STEP_CATALOG[id]);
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
