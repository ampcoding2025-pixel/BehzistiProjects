/** Client-side mirror of registry families — used before investigate returns relatedKpis. */
export const KPI_FAMILIES: { id: string; label: string; kpiIds: string[] }[] = [
  {
    id: "volume",
    label: "حجم و شکایت",
    kpiIds: ["total-requests", "total-complaints", "complaint-share"],
  },
  {
    id: "reply-quality",
    label: "کیفیت پاسخ",
    kpiIds: ["d1-complaint", "d1-complaint-ex-voice", "voice-noise-share"],
  },
];

export type PreferredChart = "contribution" | "reply-trend" | "subject-rate" | "process";

const CHART_BY_KPI: Record<string, PreferredChart> = {
  "total-requests": "contribution",
  "total-complaints": "contribution",
  "complaint-share": "contribution",
  "d1-complaint": "reply-trend",
  "d1-complaint-ex-voice": "reply-trend",
  "voice-noise-share": "subject-rate",
};

export function relatedKpiIds(kpiId: string): string[] {
  const fam = KPI_FAMILIES.find((f) => f.kpiIds.includes(kpiId));
  if (!fam) return [kpiId];
  return [kpiId, ...fam.kpiIds.filter((id) => id !== kpiId)];
}

export function preferredChartFor(kpiId: string): PreferredChart {
  return CHART_BY_KPI[kpiId] || "contribution";
}

export function familyLabelFor(kpiId: string): string | null {
  return KPI_FAMILIES.find((f) => f.kpiIds.includes(kpiId))?.label ?? null;
}
