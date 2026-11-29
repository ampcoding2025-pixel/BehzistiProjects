"use client";

import { useEffect, useState } from "react";
import { MagicPenButton } from "@/components/MagicPenButton";
import { draftCategoryCorrectiveAction, type CategoryActionDraft } from "@/lib/categoryActionDraft";
import type { FishboneCategory } from "@/types/fishbone";
import { STATUS_COLORS } from "@/types/fishbone";

export type CategoryActionSubmit = CategoryActionDraft & { categoryId: string; categoryName: string };

export function CategoryEditor({
  category,
  selectedCauseId,
  problemHint,
  onSelectCause,
  onSubmitCategoryAction,
}: {
  category: FishboneCategory;
  selectedCauseId?: string | null;
  problemHint?: string;
  onSelectCause: (causeId: string) => void;
  onSubmitCategoryAction?: (draft: CategoryActionSubmit) => Promise<void> | void;
}) {
  const [formOpen, setFormOpen] = useState(false);
  const [draft, setDraft] = useState<CategoryActionDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  function openAiForm() {
    setDraft(draftCategoryCorrectiveAction(category, problemHint));
    setFormOpen(true);
    setMsg(null);
  }

  function closeForm() {
    setFormOpen(false);
  }

  useEffect(() => {
    if (!formOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeForm();
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [formOpen]);

  async function submit() {
    if (!draft || !onSubmitCategoryAction) return;
    setBusy(true);
    setMsg(null);
    try {
      await onSubmitCategoryAction({
        ...draft,
        categoryId: category.id,
        categoryName: category.name,
      });
      setMsg("اقدام اصلاحی ثبت شد.");
      setFormOpen(false);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="relative flex h-72 flex-col rounded-lg border border-slate-200 bg-white p-4 pt-5">
        <span className="absolute left-2 top-2">
          <MagicPenButton
            nested
            title="اقدام اصلاحی هوشمند برای این دسته"
            onClick={openAiForm}
            busy={busy}
          />
        </span>
        <div className="mb-2 shrink-0 pl-10">
          <h3 className="text-sm font-semibold text-slate-900">{category.name}</h3>
        </div>

        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pe-1">
          {category.causes.map((cause) => (
            <div
              key={cause.id}
              className={`flex w-full items-center gap-2 rounded-lg p-2 text-sm ${
                selectedCauseId === cause.id ? "bg-teal-50 ring-1 ring-teal-600" : "bg-slate-50"
              }`}
            >
              <button
                type="button"
                onClick={() => onSelectCause(cause.id)}
                className="flex min-w-0 flex-1 items-center gap-2 text-right hover:opacity-90"
              >
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: STATUS_COLORS[cause.status] }}
                />
                <span className="min-w-0 flex-1 truncate">{cause.text}</span>
              </button>
              <MagicPenButton
                nested
                size="sm"
                tone="rose"
                title={`جزئیات علت: ${cause.text}`}
                onClick={() => onSelectCause(cause.id)}
              />
            </div>
          ))}
          {!category.causes.length ? (
            <p className="px-1 text-[11px] text-slate-400">علتی در این دسته نیست.</p>
          ) : null}
        </div>

        {msg ? <p className="mt-2 shrink-0 text-[11px] text-slate-600">{msg}</p> : null}
      </div>

      {formOpen && draft ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby={`category-action-${category.id}`}
          onClick={closeForm}
        >
          <div
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-slate-200 bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between gap-2">
              <p id={`category-action-${category.id}`} className="text-sm font-semibold text-slate-900">
                اقدام اصلاحی — {category.name}
              </p>
              <button
                type="button"
                className="rounded-md px-2 py-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                onClick={closeForm}
                aria-label="بستن"
              >
                ✕
              </button>
            </div>

            <label className="mb-3 block text-[11px] text-slate-600">
              عنوان اقدام
              <input
                value={draft.title}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm"
              />
            </label>
            <label className="mb-3 block text-[11px] text-slate-600">
              مالک / واحد مسئول
              <input
                value={draft.owner}
                onChange={(e) => setDraft({ ...draft, owner: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm"
              />
            </label>
            <label className="mb-3 block text-[11px] text-slate-600">
              شرح و شواهد
              <textarea
                value={draft.notes}
                onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                rows={5}
                className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm leading-6"
              />
            </label>
            <label className="mb-4 block text-[11px] text-slate-600">
              اثر مورد انتظار
              <input
                value={draft.expectedImpact}
                onChange={(e) => setDraft({ ...draft, expectedImpact: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm"
              />
            </label>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy || !onSubmitCategoryAction}
                onClick={() => void submit()}
                className="rounded-md bg-teal-700 px-3 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-60"
              >
                {busy ? "در حال ثبت…" : "ثبت اقدام اصلاحی"}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={openAiForm}
                className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 hover:bg-slate-50"
              >
                بازتولید پیش‌نویس
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={closeForm}
                className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 hover:bg-slate-50"
              >
                بستن
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
