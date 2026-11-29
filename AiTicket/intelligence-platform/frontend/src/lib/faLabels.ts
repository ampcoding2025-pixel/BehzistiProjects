/** Manager-facing Persian labels — keep machine keys internal. */

export const SEVERITY_FA: Record<string, string> = {
  critical: "بحرانی",
  warning: "هشدار",
  info: "اطلاع",
};

export const ANOMALY_RULE_FA: Record<string, string> = {
  severe_target_breach: "انحراف شدید از هدف",
  target_breach: "انحراف از هدف",
  large_period_delta: "تغییر زیاد نسبت به دوره قبل",
  zscore_vs_history: "انحراف معنادار از میانگین تاریخی",
  consecutive_decline: "کاهش متوالی در سه دوره اخیر",
  consecutive_worsening_rise: "افزایش متوالی نامطلوب",
  high_concentration: "تمرکز بالای سهم",
  mean_shift: "جابه‌جایی میانگین",
};

export const FINDING_TYPE_FA: Record<string, string> = {
  observation: "مشاهده",
  association: "هم‌بستگی",
  hypothesis: "فرضیه",
  limitation: "محدودیت",
  recommendation: "پیشنهاد",
  anomaly: "هشدار آماری",
};

export const EVIDENCE_KIND_FA: Record<string, string> = {
  observation: "مشاهده",
  association: "هم‌بستگی",
  document: "سند",
  note: "یادداشت",
  limitation: "محدودیت",
  metric: "شاخص",
};

export const CONFIDENCE_FA: Record<string, string> = {
  high: "بالا",
  medium: "متوسط",
  low: "پایین",
  illustrative: "نمونه‌ای",
};

export const QUESTION_STATUS_FA: Record<string, string> = {
  answered: "پاسخ‌داده‌شده",
  partial: "ناقص",
  open: "باز",
  blocked: "مسدود",
  insufficient_data: "داده ناکافی",
};

export const CAUSE_STATUS_FA: Record<string, string> = {
  hypothesis: "فرضیه",
  verified: "تایید",
  rejected: "ردشده",
};

export const METHOD_FA: Record<string, string> = {
  target_gap_analysis: "تحلیل فاصله از هدف",
  period_delta: "مقایسه با دوره قبل",
  contribution_pareto: "تحلیل سهم (پارتو)",
  ishikawa_fishbone_map: "نمودار استخوان ماهی",
  statistical_changepoint_concentration: "نقطه تغییر و تمرکز آماری",
  rule_based_anomaly_detection: "تشخیص هشدار آماری",
  d1x_monthly_series: "سری ماهانه نرخ پاسخ",
  d1x_subject_reply_drill: "دریل موضوعی نرخ پاسخ",
  mean_shift_changepoint: "جابه‌جایی میانگین",
  cookieflow_delay_proxy: "میانگین تأخیر گردش کار",
  text_nlp_stubbed: "تحلیل متن (آزمایشی)",
};

export function faSeverity(v?: string | null): string {
  if (!v) return "—";
  return SEVERITY_FA[v] || v;
}

export function faAnomalyTitle(rule?: string | null, title?: string | null): string {
  if (title && /[\u0600-\u06FF]/.test(title)) return title;
  if (rule && ANOMALY_RULE_FA[rule]) return ANOMALY_RULE_FA[rule];
  return title || rule || "هشدار";
}

export function faFindingType(v?: string | null): string {
  if (!v) return "";
  return FINDING_TYPE_FA[v] || v;
}

export function faEvidenceKind(v?: string | null): string {
  if (!v) return "";
  return EVIDENCE_KIND_FA[v] || v;
}

export function faConfidence(v?: string | null): string {
  if (!v) return "";
  return CONFIDENCE_FA[v] || v;
}

export function faQuestionStatus(v?: string | null): string {
  if (!v) return "";
  return QUESTION_STATUS_FA[v] || v;
}

export function faMethods(methods?: string[] | null): string {
  if (!methods?.length) return "";
  return methods
    .slice(0, 4)
    .map((m) => METHOD_FA[m] || m)
    .join(" · ");
}
