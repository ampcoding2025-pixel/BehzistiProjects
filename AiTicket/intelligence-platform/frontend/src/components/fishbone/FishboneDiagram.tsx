"use client";

import { useEffect, useMemo, useState } from "react";
import { CauseEditor } from "@/components/fishbone/CauseEditor";
import { CategoryEditor, type CategoryActionSubmit } from "@/components/fishbone/CategoryEditor";
import { FishboneCanvas } from "@/components/fishbone/FishboneCanvas";
import { FishboneToolbar } from "@/components/fishbone/FishboneToolbar";
import {
  loadFishboneDiagram,
  normalizeFishboneModel,
  saveFishboneDiagram,
  seedFishboneFromInvestigation,
} from "@/services/fishboneService";
import { CAUSE_STATUS_FA } from "@/lib/faLabels";
import type { FishboneCause, FishboneDiagramModel } from "@/types/fishbone";
import { STATUS_COLORS } from "@/types/fishbone";

export type FishboneWorkspaceProps = {
  investigationId?: string | null;
  kpiId?: string | null;
  problemHint?: string;
  agentFishbone?: Parameters<typeof seedFishboneFromInvestigation>[0]["agentFishbone"];
  evidenceHints?: { id: string; claim: string; support?: string }[];
  onCreateActionFromCause?: (cause: FishboneCause) => void;
  onCreateActionFromCategory?: (draft: CategoryActionSubmit) => Promise<void> | void;
  className?: string;
};

export function FishboneDiagram({
  investigationId,
  kpiId,
  problemHint,
  agentFishbone,
  evidenceHints,
  onCreateActionFromCause,
  onCreateActionFromCategory,
  className,
}: FishboneWorkspaceProps) {
  const seeded = useMemo(
    () =>
      seedFishboneFromInvestigation({
        investigationId,
        kpiId,
        problem: problemHint,
        agentFishbone,
        evidenceHints,
      }),
    [investigationId, kpiId, problemHint, agentFishbone, evidenceHints],
  );

  const [model, setModel] = useState<FishboneDiagramModel>(seeded);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [selected, setSelected] = useState<{ categoryId: string; causeId: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!investigationId) {
        setModel(seeded);
        setDirty(false);
        return;
      }
      try {
        const saved = await loadFishboneDiagram(investigationId);
        if (cancelled) return;
        // Prefer fresh agent-seeded labels; keep تایید/رد status from saved by cause id.
        if (seeded.categories.length) {
          const statusById = new Map<string, FishboneCause["status"]>();
          for (const cat of saved?.categories ?? []) {
            for (const cause of cat.causes) statusById.set(cause.id, cause.status);
          }
          setModel({
            ...seeded,
            categories: seeded.categories.map((cat) => ({
              ...cat,
              causes: cat.causes.map((cause) => ({
                ...cause,
                status: statusById.get(cause.id) ?? cause.status,
              })),
            })),
          });
          setDirty(false);
        } else if (saved?.categories?.length) {
          setModel(normalizeFishboneModel(saved));
          setDirty(false);
        } else {
          setModel(seeded);
          setDirty(false);
        }
      } catch {
        if (!cancelled) {
          setModel(seeded);
          setDirty(Boolean(seeded.categories.length));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [investigationId, seeded]);

  const selectedCause = selected
    ? model.categories.find((c) => c.id === selected.categoryId)?.causes.find((c) => c.id === selected.causeId)
    : null;

  const verifiedCount = model.categories.reduce(
    (n, c) => n + c.causes.filter((x) => x.status === "verified").length,
    0,
  );

  function patchModel(next: FishboneDiagramModel) {
    setModel(next);
    setDirty(true);
  }

  function updateCause(categoryId: string, causeId: string, changes: Partial<FishboneCause>) {
    patchModel({
      ...model,
      categories: model.categories.map((cat) =>
        cat.id === categoryId
          ? {
              ...cat,
              causes: cat.causes.map((cause) => (cause.id === causeId ? { ...cause, ...changes } : cause)),
            }
          : cat,
      ),
    });
  }

  function removeCause(categoryId: string, causeId: string) {
    patchModel({
      ...model,
      categories: model.categories.map((cat) =>
        cat.id === categoryId ? { ...cat, causes: cat.causes.filter((c) => c.id !== causeId) } : cat,
      ),
    });
    setSelected(null);
  }

  async function onSave() {
    setSaving(true);
    setSaveMsg(null);
    try {
      const saved = await saveFishboneDiagram({
        ...model,
        investigationId: investigationId ?? model.investigationId,
        kpiId: kpiId ?? model.kpiId,
      });
      setModel(saved);
      setDirty(false);
      setSaveMsg("نمودار در پایگاه تحقیق ذخیره شد.");
    } catch (e) {
      setSaveMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className={`space-y-4 ${className ?? ""}`}>
      <FishboneToolbar
        dirty={dirty}
        saving={saving}
        verifiedCount={verifiedCount}
        onSave={() => void onSave()}
        onReset={() => {
          setModel(seeded);
          setDirty(true);
          setSelected(null);
        }}
      />

      <FishboneCanvas
        problem={model.problem}
        categories={model.categories}
        selectedCauseId={selected?.causeId}
        onSelectCause={(categoryId, cause) => setSelected({ categoryId, causeId: cause.id })}
      />

      <div className="flex flex-wrap gap-3 text-[11px] text-slate-600">
        {(["hypothesis", "verified", "rejected"] as const).map((s) => (
          <span key={s} className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5" style={{ background: STATUS_COLORS[s], clipPath: "polygon(50% 0%, 100% 25%, 100% 75%, 50% 100%, 0% 75%, 0% 25%)" }} />
            {s === "verified" ? "تایید" : CAUSE_STATUS_FA[s]}
          </span>
        ))}
      </div>

      {model.categories.length ? (
        <div className="grid auto-rows-fr gap-3 md:grid-cols-2 xl:grid-cols-3">
          {model.categories.map((category) => (
            <CategoryEditor
              key={category.id}
              category={category}
              problemHint={model.problem}
              selectedCauseId={selected?.categoryId === category.id ? selected.causeId : null}
              onSelectCause={(causeId) => setSelected({ categoryId: category.id, causeId })}
              onSubmitCategoryAction={onCreateActionFromCategory}
            />
          ))}
        </div>
      ) : (
        <p className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
          پس از اجرای تحقیق، دسته‌های علل اینجا ظاهر می‌شوند.
        </p>
      )}

      {selected && selectedCause ? (
        <CauseEditor
          cause={selectedCause}
          onChange={(changes) => updateCause(selected.categoryId, selected.causeId, changes)}
          onDelete={() => removeCause(selected.categoryId, selected.causeId)}
          onClose={() => setSelected(null)}
          onCreateAction={onCreateActionFromCause}
        />
      ) : null}

      {saveMsg ? <p className="text-xs text-slate-600">{saveMsg}</p> : null}
    </div>
  );
}

export default FishboneDiagram;
