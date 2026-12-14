import type { DiskFamily } from "@/lib/types";

export type AccessTypeRef = {
  family: DiskFamily;
  /** یارانه: SupplyLocationId as string; مستمری: catalog id (mst-base, …) */
  typeId: string;
  label: string;
};

/** مستمری types available for ACL (aligned with catalog). */
export const MOSTAMARI_ACCESS_TYPES: AccessTypeRef[] = [
  {
    family: "mostamari",
    typeId: "mst-base",
    label: "مستمری (اعتبارات سازمان) · Ky=Mst_131500",
  },
  {
    family: "mostamari",
    typeId: "mst-hadafmandi",
    label: "افزایش مستمری (هدفمندی) · Ky=Mst_HDF",
  },
  {
    family: "mostamari",
    typeId: "mst-hagh-family",
    label: "حق پرستاری خانواده محور · Ky=Mst_F_PRSTRI",
  },
  {
    family: "mostamari",
    typeId: "mst-hagh-spinal",
    label: "حق پرستاری ضایعه نخاعی · Ky=Mst_PARASTARI",
  },
  {
    family: "mostamari",
    typeId: "mst-emdad",
    label: "کمک هزینه امداد · Ky=Mst_Emdad",
  },
  {
    family: "mostamari",
    typeId: "mst-negahdari-bio",
    label: "نگهداری فرزندان — پدر/مادر زیستی (#51) · Ky=Mst_Neg_BIO",
  },
  {
    family: "mostamari",
    typeId: "mst-negahdari-jad",
    label: "نگهداری فرزندان — جد پدری (#52) · Ky=Mst_Neg_JAD",
  },
  {
    family: "mostamari",
    typeId: "mst-negahdari-jaygozin",
    label: "نگهداری فرزندان — جایگزین (#53) · Ky=Mst_Neg_JAY",
  },
  {
    family: "mostamari",
    typeId: "mst-made27",
    label: "ماده ۲۷ (#39) · Ky=MADE27",
  },
  {
    family: "mostamari",
    typeId: "mst-lavazem",
    label: "لوازم بهداشتی (#41) · Ky=Behdashti",
  },
  {
    family: "mostamari",
    typeId: "mst-hagh-hessi",
    label: "حق پرستاری حسی/چندگانه (#43) · Ky=Mst_H_PRSTRI",
  },
  {
    family: "mostamari",
    typeId: "mst-hagh-otism",
    label: "حق پرستاری اتیسم (#54) · Ky=Mst_O_PARASTARI",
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
    label: t.label.split("·")[0]?.trim() || t.label,
    title: t.label,
  }));
}
