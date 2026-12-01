"use client";

const LABELS: Record<string, { fa: string; className: string }> = {
  OBSERVATION: { fa: "مشاهده", className: "bg-slate-100 text-slate-800 border-slate-200" },
  ANALYTICAL_FINDING: { fa: "یافته تحلیلی", className: "bg-sky-50 text-sky-900 border-sky-200" },
  ASSOCIATION: { fa: "هم‌بستگی", className: "bg-amber-50 text-amber-950 border-amber-200" },
  HYPOTHESIS: { fa: "فرضیه", className: "bg-violet-50 text-violet-950 border-violet-200" },
  INSUFFICIENT_EVIDENCE: {
    fa: "شواهد ناکافی",
    className: "bg-rose-50 text-rose-950 border-rose-200",
  },
  CAUSAL_SUPPORTED: { fa: "علّی پشتیبانی‌شده", className: "bg-emerald-50 text-emerald-950 border-emerald-200" },
  HUMAN_VERIFIED: { fa: "تأیید انسانی", className: "bg-teal-50 text-teal-950 border-teal-200" },
  LIMITATION: { fa: "محدودیت", className: "bg-orange-50 text-orange-950 border-orange-200" },
  RECOMMENDATION: { fa: "پیشنهاد", className: "bg-indigo-50 text-indigo-950 border-indigo-200" },
};

function normalize(status?: string | null): string {
  if (!status) return "HYPOTHESIS";
  return status.replace(/\s+/g, "_").toUpperCase();
}

export function EvidenceStatusBadge({
  status,
  className = "",
}: {
  status?: string | null;
  className?: string;
}) {
  const key = normalize(status);
  const meta = LABELS[key] || {
    fa: status || "نامشخص",
    className: "bg-slate-50 text-slate-700 border-slate-200",
  };
  return (
    <span
      className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-medium ${meta.className} ${className}`}
      title={key}
    >
      {meta.fa}
    </span>
  );
}
