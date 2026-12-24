"use client";

import { useCallback, useEffect, useState } from "react";

type TaxonomyInquiry = {
  id: string;
  createdAt: string;
  status: string;
  inquiryText: string;
  didbanTaxonomy?: string;
  modelSuggestedTaxonomy: string;
  modelRationale?: string;
  staffTaxonomy?: string;
  staffNote?: string;
  visitorName?: string;
  didbanCaseId?: string;
};

export function TaxonomyQueue({ dir }: { dir: "rtl" | "ltr" }) {
  const fa = dir === "rtl";
  const [items, setItems] = useState<TaxonomyInquiry[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<
    Record<string, { staffTaxonomy: string; staffNote: string }>
  >({});

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/taxonomy-inquiries", { cache: "no-store" });
      const data = (await res.json()) as {
        items?: TaxonomyInquiry[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || "Load failed");
      const next = data.items || [];
      setItems(next);
      setDrafts((prev) => {
        const out = { ...prev };
        for (const item of next) {
          if (!out[item.id]) {
            out[item.id] = {
              staffTaxonomy: item.staffTaxonomy || item.modelSuggestedTaxonomy || "",
              staffNote: item.staffNote || "",
            };
          }
        }
        return out;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Load failed");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(
    id: string,
    status: "approved" | "needs_edit" | "rejected",
  ) {
    setBusyId(id);
    setError(null);
    try {
      const draft = drafts[id] || { staffTaxonomy: "", staffNote: "" };
      const res = await fetch("/api/taxonomy-inquiries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update",
          id,
          status,
          staffTaxonomy: draft.staffTaxonomy,
          staffNote: draft.staffNote,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Save failed");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setBusyId(null);
    }
  }

  function copyModel(id: string, model: string) {
    setDrafts((prev) => ({
      ...prev,
      [id]: {
        staffTaxonomy: model,
        staffNote: prev[id]?.staffNote || "",
      },
    }));
  }

  return (
    <section className="tm-panel" dir={dir}>
      <div className="tm-toolbar">
        <div>
          <h2 className="tm-section-title">
            {fa ? "صف طبقه‌بندی درخواست" : "Taxonomy review queue"}
          </h2>
          <p className="tm-desc" style={{ margin: "6px 0 0" }}>
            {fa
              ? "پیشنهاد مدل حفظ می‌شود؛ طبقه‌بندی کارشناس را جداگانه ویرایش یا از روی مدل کپی کنید. فعلاً فقط در ذخیره محلی."
              : "Model suggestion is kept; edit staff taxonomy separately or copy from the model. Local JSON only for now."}
          </p>
        </div>
        <button type="button" className="tm-btn tm-btn--ghost" onClick={() => void load()}>
          {fa ? "بازخوانی" : "Refresh"}
        </button>
      </div>

      {error ? <p className="tm-alert tm-alert--error">{error}</p> : null}

      {!items.length ? (
        <p className="tm-desc">
          {fa
            ? "هنوز موردی نیست. از فرم اطلاعات مراجع، نمونه تصادفی و پیشنهاد مدل را بزنید."
            : "No items yet. Use the visitor form: random Didban sample → suggest taxonomy."}
        </p>
      ) : (
        <ul className="tm-tax-list">
          {items.map((item) => {
            const draft = drafts[item.id] || {
              staffTaxonomy: item.staffTaxonomy || "",
              staffNote: "",
            };
            return (
              <li key={item.id} className="tm-tax-card">
                <header className="tm-tax-card__head">
                  <strong dir="ltr">{item.id}</strong>
                  <span className="tm-badge tm-badge--muted">{item.status}</span>
                </header>
                <p className="tm-tax-card__inquiry">{item.inquiryText}</p>
                <dl className="tm-tax-card__meta">
                  {item.didbanTaxonomy ? (
                    <div>
                      <dt>{fa ? "دیده‌بان" : "Didban"}</dt>
                      <dd>{item.didbanTaxonomy}</dd>
                    </div>
                  ) : null}
                  <div>
                    <dt>{fa ? "پیشنهاد مدل (ثابت)" : "Model (kept)"}</dt>
                    <dd>
                      <strong>{item.modelSuggestedTaxonomy}</strong>
                      <button
                        type="button"
                        className="tm-btn tm-btn--ghost tm-btn--sm"
                        onClick={() =>
                          copyModel(item.id, item.modelSuggestedTaxonomy)
                        }
                      >
                        {fa ? "کپی به فیلد کارشناس" : "Copy to staff field"}
                      </button>
                    </dd>
                  </div>
                  {item.modelRationale ? (
                    <div>
                      <dt>{fa ? "توضیح مدل" : "Rationale"}</dt>
                      <dd>{item.modelRationale}</dd>
                    </div>
                  ) : null}
                </dl>
                <label className="tm-field">
                  <span>{fa ? "طبقه‌بندی کارشناس" : "Staff taxonomy"}</span>
                  <input
                    value={draft.staffTaxonomy}
                    onChange={(e) =>
                      setDrafts((prev) => ({
                        ...prev,
                        [item.id]: {
                          ...draft,
                          staffTaxonomy: e.target.value,
                        },
                      }))
                    }
                  />
                </label>
                <label className="tm-field">
                  <span>{fa ? "یادداشت" : "Note"}</span>
                  <input
                    value={draft.staffNote}
                    onChange={(e) =>
                      setDrafts((prev) => ({
                        ...prev,
                        [item.id]: {
                          ...draft,
                          staffNote: e.target.value,
                        },
                      }))
                    }
                  />
                </label>
                <div className="tm-tax-card__actions">
                  <button
                    type="button"
                    className="tm-btn tm-btn--primary"
                    disabled={busyId === item.id}
                    onClick={() => void save(item.id, "approved")}
                  >
                    {fa ? "تأیید و ادامه" : "Approve"}
                  </button>
                  <button
                    type="button"
                    className="tm-btn tm-btn--ghost"
                    disabled={busyId === item.id}
                    onClick={() => void save(item.id, "needs_edit")}
                  >
                    {fa ? "ذخیره اصلاح" : "Save edit"}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
