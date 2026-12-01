"use client";

import { EvidenceStatusBadge } from "@/components/EvidenceStatusBadge";

export function EvidenceValidationPanel({
  validation,
  epistemic,
  caseAssociation,
}: {
  validation?: {
    ok: boolean;
    blocking: string[];
    warnings: string[];
    notes?: string[];
    publishAsEvidenceBased?: boolean;
  } | null;
  epistemic?: Record<string, unknown> | null;
  caseAssociation?: {
    evidenceStatus?: string;
    causallyValidated?: boolean;
    delayDifferenceDays?: number | null;
    interpretation?: string;
    caveat?: string;
  } | null;
}) {
  if (!validation && !caseAssociation && !epistemic) return null;

  return (
    <section className="rounded-xl border border-[var(--border)] bg-white p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="text-base font-bold text-slate-900">اعتبارسنجی شواهد</h2>
        {validation ? (
          <EvidenceStatusBadge
            status={validation.ok ? "ANALYTICAL_FINDING" : "INSUFFICIENT_EVIDENCE"}
          />
        ) : null}
        {epistemic?.rootCauseStatus ? (
          <EvidenceStatusBadge status={String(epistemic.rootCauseStatus)} />
        ) : null}
      </div>

      {validation ? (
        <div className="space-y-2 text-sm text-slate-700">
          <p>
            انتشار شواهدمحور:{" "}
            <span className="font-semibold">
              {validation.publishAsEvidenceBased ? "مجاز (با احتیاط)" : "غیرمجاز / محدود"}
            </span>
            {validation.ok ? " · بدون مسدودکننده" : " · دارای مسدودکننده"}
          </p>
          {validation.blocking?.length ? (
            <ul className="list-disc space-y-1 pr-5 text-rose-800">
              {validation.blocking.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          ) : null}
          {validation.warnings?.length ? (
            <ul className="list-disc space-y-1 pr-5 text-amber-900">
              {validation.warnings.slice(0, 8).map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {caseAssociation ? (
        <div className="mt-3 rounded-lg border border-slate-100 bg-slate-50/80 px-3 py-2 text-xs leading-6 text-slate-700">
          <div className="mb-1 flex items-center gap-2">
            <span className="font-semibold text-slate-900">پیوند موردی صوت/غیرصوت</span>
            <EvidenceStatusBadge status={caseAssociation.evidenceStatus} />
          </div>
          {caseAssociation.delayDifferenceDays != null ? (
            <p>اختلاف میانگین تأخیر: {caseAssociation.delayDifferenceDays} روز</p>
          ) : null}
          <p>{caseAssociation.interpretation || caseAssociation.caveat}</p>
          {!caseAssociation.causallyValidated ? (
            <p className="mt-1 text-amber-900">علّیت تأیید نشده — فقط association.</p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
