"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { FishboneDiagram } from "@/components/fishbone/FishboneDiagram";
import { createAction } from "@/lib/api";
import type { FishboneCause } from "@/types/fishbone";

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL?.trim() || "/intelligence-api";

export default function InvestigationFishbonePage() {
  const params = useParams<{ id: string }>();
  const investigationId = params?.id;
  const [problem, setProblem] = useState<string>("");
  const [kpiId, setKpiId] = useState<string | null>(null);
  const [agentFishbone, setAgentFishbone] = useState<Record<string, unknown> | null>(null);
  const [evidence, setEvidence] = useState<{ id: string; claim: string; support?: string }[]>([]);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!investigationId) return;
    (async () => {
      const res = await fetch(`${API_BASE}/v1/investigations/${investigationId}`, { cache: "no-store" });
      if (!res.ok) {
        setMsg(await res.text());
        return;
      }
      const row = await res.json();
      const payload = row.payload || row;
      setKpiId(row.kpi_id || payload?.kpi?.id || null);
      setProblem(payload?.fishbone?.effect?.detail || payload?.kpi?.label || row.kpi_id);
      setAgentFishbone(payload?.fishbone ?? null);
      setEvidence(
        (payload?.evidence || []).map((e: { id: string; claim: string; support?: string }) => ({
          id: e.id,
          claim: e.claim,
          support: e.support,
        })),
      );
    })();
  }, [investigationId]);

  async function onCreateActionFromCause(cause: FishboneCause) {
    if (!kpiId) return;
    try {
      await createAction({
        kpiId,
        title: `علت ریشه‌ای: ${cause.text}`,
        investigationId,
        notes: cause.evidence || "از علت تأییدشده در نمودار استخوان ماهی",
      });
      setMsg("اقدام بهبود از علت تأییدشده ثبت شد.");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <main className="mx-auto max-w-7xl space-y-4 p-5" dir="rtl">
      <header>
        <p className="text-xs font-medium text-teal-800">آی‌تیکت · تحقیق علل ریشه‌ای</p>
        <h1 className="mt-1 text-xl font-bold text-slate-900">نمودار استخوان ماهی</h1>
        <p className="text-sm text-slate-500">شناسه تحقیق: {investigationId}</p>
        {msg ? <p className="mt-2 text-xs text-slate-600">{msg}</p> : null}
      </header>
      <FishboneDiagram
        investigationId={investigationId}
        kpiId={kpiId}
        problemHint={problem}
        agentFishbone={agentFishbone as never}
        evidenceHints={evidence}
        onCreateActionFromCause={(c) => void onCreateActionFromCause(c)}
      />
    </main>
  );
}
