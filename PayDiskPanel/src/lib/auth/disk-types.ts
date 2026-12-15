import type { DiskFamily } from "@/lib/types";

export type AccessTypeRef = {
  family: DiskFamily;
  /** یارانه: SupplyLocationId as string; مستمری: catalog id (mst-base, …) */
  typeId: string;
  label: string;
};

/** مستمری types available for ACL (aligned with catalog / MOSTAMARI_TYPES). */
export const MOSTAMARI_ACCESS_TYPES: AccessTypeRef[] = [
  {
    family: "mostamari",
    typeId: "mst-base",
    label: "Mst_131500 · مستمری (اعتبارات سازمان)",
  },
  {
    family: "mostamari",
    typeId: "mst-hadafmandi",
    label: "Mst_HDF · افزایش مستمری (هدفمندی)",
  },
  {
    family: "mostamari",
    typeId: "mst-emdad",
    label: "#8 · کمک هزینه امداد",
  },
  {
    family: "mostamari",
    typeId: "mst-hagh-spinal",
    label: "#37 · حق پرستاری ضایعه نخاعی",
  },
  {
    family: "mostamari",
    typeId: "mst-made27",
    label: "#39 · ماده ۲۷",
  },
  {
    family: "mostamari",
    typeId: "mst-hagh-family",
    label: "#40 · حق پرستاری خانواده محور",
  },
  {
    family: "mostamari",
    typeId: "mst-lavazem",
    label: "#41 · لوازم بهداشتی",
  },
  {
    family: "mostamari",
    typeId: "mst-hagh-hessi",
    label: "#43 · حق پرستاری حسی/چندگانه",
  },
  {
    family: "mostamari",
    typeId: "mst-negahdari-bio",
    label: "#51 · نگهداری فرزندان — پدر/مادر زیستی",
  },
  {
    family: "mostamari",
    typeId: "mst-negahdari-jad",
    label: "#52 · نگهداری فرزندان — جد پدری",
  },
  {
    family: "mostamari",
    typeId: "mst-negahdari-jaygozin",
    label: "#53 · نگهداری فرزندان — جایگزین",
  },
  {
    family: "mostamari",
    typeId: "mst-hagh-otism",
    label: "#54 · حق پرستاری اتیسم",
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
