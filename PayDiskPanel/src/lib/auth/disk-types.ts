import type { DiskFamily } from "@/lib/types";

export type AccessTypeRef = {
  family: DiskFamily;
  /** یارانه: SupplyLocationId as string; مستمری: catalog id (mst-base, …) */
  typeId: string;
  label: string;
  /** Full title for hover tooltip (when label is truncated). */
  description?: string;
};

/** مستمری types available for ACL (aligned with catalog / MOSTAMARI_TYPES). */
export const MOSTAMARI_ACCESS_TYPES: AccessTypeRef[] = [
  {
    family: "mostamari",
    typeId: "mst-base",
    label: "Mst_131500 · مستمری (اعتبارات سازمان)",
    description: "مستمری از محل اعتبارات سازمان (Mst_131500)",
  },
  {
    family: "mostamari",
    typeId: "mst-hadafmandi",
    label: "Mst_HDF · افزایش مستمری (هدفمندی)",
    description: "افزایش مستمری از محل هدفمندی (Mst_HDF)",
  },
  {
    family: "mostamari",
    typeId: "mst-emdad",
    label: "#8 · کمک هزینه امداد",
    description: "#8 · کمک هزینه امداد",
  },
  {
    family: "mostamari",
    typeId: "mst-hagh-spinal",
    label: "#37 · حق پرستاری نخاعی",
    description: "#37 · حق پرستاری ضایعه نخاعی",
  },
  {
    family: "mostamari",
    typeId: "mst-made27",
    label: "#39 · ماده ۲۷",
    description: "#39 · کمک هزینه معیشت ماده ۲۷ قانون حمایت از معلولین",
  },
  {
    family: "mostamari",
    typeId: "mst-hagh-family",
    label: "#40 · حق پرستاری خانواده",
    description: "#40 · حق پرستاری خانواده محور",
  },
  {
    family: "mostamari",
    typeId: "mst-lavazem",
    label: "#41 · لوازم بهداشتی",
    description: "#41 · کمک هزینه تامین لوازم بهداشتی",
  },
  {
    family: "mostamari",
    typeId: "mst-hagh-hessi",
    label: "#43 · حق پرستاری حسی",
    description: "#43 · حق پرستاری افراد دارای معلولیت‌های حسی و چندگانه",
  },
  {
    family: "mostamari",
    typeId: "mst-negahdari-bio",
    label: "#51 · نگهداری — زیستی",
    description:
      "#51 · کمک هزینه نگهداری از فرزندان تحت سرپرستی پدر یا مادر زیستی",
  },
  {
    family: "mostamari",
    typeId: "mst-negahdari-jad",
    label: "#52 · نگهداری — جد پدری",
    description:
      "#52 · کمک هزینه نگهداری از فرزندان تحت سرپرستی پدر بزرگ (جد پدری)",
  },
  {
    family: "mostamari",
    typeId: "mst-negahdari-jaygozin",
    label: "#53 · نگهداری — جایگزین",
    description:
      "#53 · کمک هزینه نگهداری از فرزندان در خانواده جایگزین و فرزندان مستقل",
  },
  {
    family: "mostamari",
    typeId: "mst-hagh-otism",
    label: "#54 · حق پرستاری اتیسم",
    description: "#54 · حق پرستاری افراد دارای اختلال طیف اتیسم",
  },
];

/** Map ACL / filter typeId → PayedTransaction.Ky (safe for client + server). */
export const MOSTAMARI_KY_BY_TYPE: Record<string, string> = {
  "mst-base": "Mst_131500",
  "mst-hadafmandi": "Mst_HDF",
  "mst-hagh-family": "Mst_F_PRSTRI",
  "mst-hagh-spinal": "Mst_PARASTARI",
  "mst-emdad": "Mst_Emdad",
  "mst-negahdari-bio": "Mst_Neg_BIO",
  "mst-negahdari-jad": "Mst_Neg_JAD",
  "mst-negahdari-jaygozin": "Mst_Neg_JAY",
  "mst-made27": "MADE27",
  "mst-lavazem": "Behdashti",
  "mst-hagh-hessi": "Mst_H_PRSTRI",
  "mst-hagh-otism": "Mst_O_PARASTARI",
};

export function mostamariTypeOptions() {
  return MOSTAMARI_ACCESS_TYPES.map((t) => ({
    value: t.typeId,
    label: t.label,
    title: t.label,
  }));
}
